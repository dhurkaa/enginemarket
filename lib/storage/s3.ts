import { createHash, createHmac } from "node:crypto";

/**
 * A small client for S3-compatible object storage (Amazon S3, Cloudflare R2, Backblaze B2, MinIO, …): put,
 * get and delete one object, signed with AWS Signature Version 4. No SDK: the three calls and the signature
 * are about a hundred lines, and the official SDK would be by far the largest dependency of the project.
 *
 * Addresses are path-style (endpoint/bucket/key), which every compatible service accepts.
 */

export interface S3Config {
  /** e.g. https://s3.eu-central-1.amazonaws.com or https://<account>.r2.cloudflarestorage.com */
  endpoint: string;
  /** e.g. eu-central-1; "auto" for Cloudflare R2. */
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Put before every key, e.g. "listings/". */
  prefix: string;
}

type Env = Record<string, string | undefined>;

/** The storage settings, or what is missing. Nothing here is ever logged. */
export function s3Config(env: Env = process.env): { ok: true; config: S3Config } | { ok: false; missing: string[] } {
  const need = ["S3_ENDPOINT", "S3_REGION", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"];
  const missing = need.filter((k) => !(env[k] ?? "").trim());
  if (missing.length) return { ok: false, missing };
  return {
    ok: true,
    config: {
      endpoint: env.S3_ENDPOINT!.trim().replace(/\/+$/, ""),
      region: env.S3_REGION!.trim(),
      bucket: env.S3_BUCKET!.trim(),
      accessKeyId: env.S3_ACCESS_KEY_ID!.trim(),
      secretAccessKey: env.S3_SECRET_ACCESS_KEY!.trim(),
      prefix: (env.S3_PREFIX ?? "").trim().replace(/^\/+/, ""),
    },
  };
}

const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Uint8Array, data: string) => createHmac("sha256", key).update(data).digest();
/** RFC 3986 encoding as the signature requires it: everything but unreserved characters, "/" kept in paths. */
const encode = (s: string, keepSlash = false) =>
  encodeURIComponent(s)
    .replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/%2F/g, keepSlash ? "/" : "%2F");

export interface SignInput {
  method: string;
  url: URL;
  /** Headers to send and sign. Host, x-amz-date and x-amz-content-sha256 are added. */
  headers?: Record<string, string>;
  /** SHA-256 of the body, hex. */
  payloadHash: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  service?: string;
  now?: Date;
}

/** AWS Signature Version 4. Returns every header to send, including Authorization. */
export function signV4(input: SignInput): Record<string, string> {
  const service = input.service ?? "s3";
  const amzDate = (input.now ?? new Date()).toISOString().replace(/[-:]|\.\d{3}/g, "");
  const date = amzDate.slice(0, 8);
  const headers: Record<string, string> = { ...Object.fromEntries(Object.entries(input.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v])) };
  headers.host = input.url.host;
  headers["x-amz-content-sha256"] = input.payloadHash;
  headers["x-amz-date"] = amzDate;

  const names = Object.keys(headers).sort();
  const canonicalHeaders = names.map((n) => `${n}:${headers[n].trim().replace(/\s+/g, " ")}\n`).join("");
  const signedHeaders = names.join(";");
  const path = input.url.pathname
    .split("/")
    .map((seg) => encode(decodeURIComponent(seg)))
    .join("/");
  const query = [...input.url.searchParams.entries()]
    .map(([k, v]) => [encode(k), encode(v)] as const)
    .sort(([a, av], [b, bv]) => (a < b ? -1 : a > b ? 1 : av < bv ? -1 : av > bv ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const canonicalRequest = [input.method.toUpperCase(), path || "/", query, canonicalHeaders, signedHeaders, input.payloadHash].join("\n");

  const scope = `${date}/${input.region}/${service}/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
  const key = hmac(hmac(hmac(hmac(`AWS4${input.secretAccessKey}`, date), input.region), service), "aws4_request");
  const signature = createHmac("sha256", key).update(toSign).digest("hex");
  return { ...headers, authorization: `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}` };
}

export class StorageError extends Error {
  constructor(
    public readonly operation: "put" | "get" | "delete",
    public readonly status: number,
  ) {
    // The service's answer can quote the request; only the status is kept.
    super(`object storage ${operation} failed with status ${status}`);
  }
}

export interface ObjectStore {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  remove(key: string): Promise<void>;
}

const TIMEOUT_MS = 20_000;

export function s3Client(c: S3Config, fetcher: typeof fetch = fetch): ObjectStore {
  const urlOf = (key: string) => new URL(`${c.endpoint}/${encode(c.bucket)}/${encode(`${c.prefix}${key}`, true)}`);
  const call = (method: string, key: string, body?: Uint8Array, extra: Record<string, string> = {}) => {
    const url = urlOf(key);
    const headers = signV4({ method, url, headers: extra, payloadHash: sha256(body ?? ""), accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey, region: c.region });
    // fetch sets Host itself.
    delete headers.host;
    return fetcher(url, { method, headers, body: body ? Buffer.from(body) : undefined, signal: AbortSignal.timeout(TIMEOUT_MS) });
  };
  return {
    async put(key, bytes, contentType) {
      const res = await call("PUT", key, bytes, { "content-type": contentType });
      if (!res.ok) throw new StorageError("put", res.status);
    },
    async get(key) {
      const res = await call("GET", key);
      if (res.status === 404) return null;
      if (!res.ok) throw new StorageError("get", res.status);
      return Buffer.from(await res.arrayBuffer());
    },
    async remove(key) {
      const res = await call("DELETE", key);
      // Deleting what is already gone is success.
      if (!res.ok && res.status !== 404) throw new StorageError("delete", res.status);
    },
  };
}
