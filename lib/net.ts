// Request helpers that must not trust the client: the caller's address and the size of what it sends.
import { isIP } from "node:net";
import { createHash } from "node:crypto";
import { sessionSecret, trustedProxyHops } from "@/lib/env";

/**
 * The client's address as seen by the outermost proxy we trust.
 *
 * X-Forwarded-For is a list the client can start itself; every proxy appends the address it received the
 * request from. With N trusted proxies in front of the app, the Nth entry from the right was written by our
 * own outermost proxy and is the only one a client cannot forge. Entries further left are ignored.
 */
export function clientIpFrom(h: Headers, hops = trustedProxyHops()): string {
  if (hops > 0) {
    const chain = (h.get("x-forwarded-for") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (chain.length) {
      const ip = normaliseIp(chain[Math.max(0, chain.length - hops)]);
      if (isIP(ip)) return ip;
    }
    const real = normaliseIp(h.get("x-real-ip") ?? "");
    if (isIP(real)) return real;
  }
  return "unknown";
}

function normaliseIp(raw: string): string {
  const s = raw.trim();
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(s);
  if (bracketed) return bracketed[1];
  const v4WithPort = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(s);
  return v4WithPort ? v4WithPort[1] : s;
}

/** A stable, non-reversible key for an address: rate limits and abuse checks never store the address itself. */
export const hashIp = (ip: string) =>
  createHash("sha256")
    .update(`${sessionSecret()}:ip:${ip}`)
    .digest("hex")
    .slice(0, 32);

export const MAX_JSON_BODY = 64 * 1024;

/**
 * Reads a request body, stopping as soon as it exceeds `max` bytes. Content-Length alone is not enough: a
 * chunked request has none, and a client can send more than it announced.
 */
export async function readLimited(req: Request, max = MAX_JSON_BODY): Promise<Buffer | null> {
  const announced = Number(req.headers.get("content-length") ?? 0);
  if (announced > max) return null;
  if (!req.body) return Buffer.alloc(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

export class BodyTooLarge extends Error {}

/** Parses JSON, urlencoded or multipart bodies within the size limit. Throws BodyTooLarge or SyntaxError. */
export async function readFields(req: Request, max = MAX_JSON_BODY): Promise<Record<string, unknown>> {
  const buf = await readLimited(req, max);
  if (buf == null) throw new BodyTooLarge();
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const v = JSON.parse(buf.toString("utf8") || "{}");
    if (v == null || typeof v !== "object" || Array.isArray(v)) throw new SyntaxError("expected an object");
    return v as Record<string, unknown>;
  }
  if (type.includes("application/x-www-form-urlencoded") || !type) {
    return Object.fromEntries(new URLSearchParams(buf.toString("utf8")).entries());
  }
  if (type.includes("multipart/form-data")) {
    const fd = await new Response(new Uint8Array(buf), { headers: { "content-type": type } }).formData();
    return Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string"));
  }
  throw new SyntaxError("unsupported content type");
}

/** Reads a cookie value that may hold percent-escapes, never throwing on a malformed one. */
export function safeDecode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return "";
  }
}
