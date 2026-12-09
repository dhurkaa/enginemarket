import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { checkConfig } from "@/lib/env";
import { s3Client, s3Config, signV4, StorageError } from "@/lib/storage/s3";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const signatureOf = (h: Record<string, string>) => h.authorization.split("Signature=")[1];

describe("AWS Signature Version 4", () => {
  // The worked examples from Amazon's S3 documentation ("Signature Calculations for the Authorization
  // Header: Transferring Payload in a Single Chunk"), with the documented keys and date.
  const base = { accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", region: "us-east-1", now: new Date("2013-05-24T00:00:00Z") };
  const bucket = "https://examplebucket.s3.amazonaws.com";

  it("signs Amazon's GET Object example", () => {
    const h = signV4({ ...base, method: "GET", url: new URL(`${bucket}/test.txt`), headers: { Range: "bytes=0-9" }, payloadHash: sha("") });
    expect(signatureOf(h)).toBe("f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41");
    expect(h.authorization).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
    );
    expect(h["x-amz-date"]).toBe("20130524T000000Z");
  });

  it("signs Amazon's PUT Object example, with a key that needs encoding", () => {
    const h = signV4({
      ...base,
      method: "PUT",
      url: new URL(`${bucket}/test$file.text`),
      headers: { date: "Fri, 24 May 2013 00:00:00 GMT", "x-amz-storage-class": "REDUCED_REDUNDANCY" },
      payloadHash: sha("Welcome to Amazon S3."),
    });
    expect(signatureOf(h)).toBe("98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd");
  });

  it("signs Amazon's examples with query strings, sorted and with empty values", () => {
    expect(signatureOf(signV4({ ...base, method: "GET", url: new URL(`${bucket}/?max-keys=2&prefix=J`), payloadHash: sha("") }))).toBe(
      "34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7",
    );
    expect(signatureOf(signV4({ ...base, method: "GET", url: new URL(`${bucket}/?lifecycle=`), payloadHash: sha("") }))).toBe(
      "fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543",
    );
  });
});

describe("object storage settings", () => {
  const full = {
    S3_ENDPOINT: "https://s3.eu-central-1.amazonaws.com/",
    S3_REGION: "eu-central-1",
    S3_BUCKET: "em-photos",
    S3_ACCESS_KEY_ID: "AKIAEXAMPLE",
    S3_SECRET_ACCESS_KEY: "secret",
  };

  it("reads complete settings and names what is missing otherwise", () => {
    expect(s3Config({ ...full, S3_PREFIX: "/listings/" })).toEqual({
      ok: true,
      config: {
        endpoint: "https://s3.eu-central-1.amazonaws.com",
        region: "eu-central-1",
        bucket: "em-photos",
        accessKeyId: "AKIAEXAMPLE",
        secretAccessKey: "secret",
        prefix: "listings/",
      },
    });
    expect(s3Config({ ...full, S3_BUCKET: " ", S3_SECRET_ACCESS_KEY: undefined })).toEqual({ ok: false, missing: ["S3_BUCKET", "S3_SECRET_ACCESS_KEY"] });
    expect(s3Config({})).toMatchObject({ ok: false });
  });

  it("is checked when the server starts", () => {
    const base = {
      APP_ENV: "production",
      NEXT_PUBLIC_SITE_URL: "https://shop.example",
      SESSION_SECRET: "x".repeat(40),
      DATABASE_URL: "postgres://u:p@db.example.com/app?sslmode=verify-full",
    };
    expect(checkConfig({ ...base, MEDIA_STORE: "s3", ...full }).errors).toEqual([]);
    expect(checkConfig({ ...base, MEDIA_STORE: "database" }).errors).toEqual([]);
    const missing = checkConfig({ ...base, MEDIA_STORE: "s3", S3_ENDPOINT: full.S3_ENDPOINT }).errors.join(" ");
    for (const k of ["S3_REGION", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"]) expect(missing).toContain(k);
    expect(checkConfig({ ...base, MEDIA_STORE: "s3", ...full, S3_ENDPOINT: "http://minio:9000" }).errors.join(" ")).toContain("S3_ENDPOINT must be an https address");
    expect(checkConfig({ ...base, MEDIA_STORE: "ftp" }).errors.join(" ")).toContain("MEDIA_STORE");
    // In development a local MinIO over http is fine.
    expect(checkConfig({ APP_ENV: "development", MEDIA_STORE: "s3", ...full, S3_ENDPOINT: "http://localhost:9000" }).errors).toEqual([]);
  });
});

describe("object storage client", () => {
  const config = { endpoint: "https://objects.example", region: "auto", bucket: "em photos", accessKeyId: "KEY", secretAccessKey: "SECRET", prefix: "listings/" };
  type Call = { url: string; method: string; headers: Record<string, string>; body: Buffer | null };

  function fake(answer: (c: Call) => Response) {
    const calls: Call[] = [];
    const fetcher = (async (url: URL | string, init?: RequestInit) => {
      const c: Call = {
        url: String(url),
        method: init?.method ?? "GET",
        headers: init?.headers as Record<string, string>,
        body: init?.body ? Buffer.from(init.body as Uint8Array) : null,
      };
      calls.push(c);
      return answer(c);
    }) as typeof fetch;
    return { calls, client: s3Client(config, fetcher) };
  }

  it("puts, gets and deletes one object at a path-style address under the prefix", async () => {
    const { calls, client } = fake((c) => (c.method === "GET" ? new Response(Buffer.from("bytes")) : new Response(null, { status: c.method === "DELETE" ? 204 : 200 })));
    await client.put("a b/1.jpg", Buffer.from("picture"), "image/jpeg");
    expect((await client.get("a b/1.jpg"))!.toString()).toBe("bytes");
    await client.remove("a b/1.jpg");

    expect(calls.map((c) => c.method)).toEqual(["PUT", "GET", "DELETE"]);
    for (const c of calls) expect(c.url).toBe("https://objects.example/em%20photos/listings/a%20b/1.jpg");
    expect(calls[0].body!.toString()).toBe("picture");
    expect(calls[0].headers["content-type"]).toBe("image/jpeg");
    expect(calls[0].headers["x-amz-content-sha256"]).toBe(sha("picture"));
    for (const c of calls) {
      expect(c.headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=KEY\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=[a-z0-9;-]+, Signature=[0-9a-f]{64}$/);
      // The key itself never travels.
      expect(JSON.stringify(c.headers)).not.toContain("SECRET");
      expect(c.headers.host).toBeUndefined();
    }
  });

  it("answers a missing object with null, treats deleting it as done, and reports failures by status only", async () => {
    const missing = fake(() => new Response("<Error><Code>NoSuchKey</Code></Error>", { status: 404 }));
    expect(await missing.client.get("gone.jpg")).toBeNull();
    await expect(missing.client.remove("gone.jpg")).resolves.toBeUndefined();

    const denied = fake(() => new Response("<Error><Code>AccessDenied</Code><AWSAccessKeyId>KEY</AWSAccessKeyId></Error>", { status: 403 }));
    for (const run of [() => denied.client.put("x.jpg", Buffer.from("x"), "image/jpeg"), () => denied.client.get("x.jpg"), () => denied.client.remove("x.jpg")]) {
      const err = await run().catch((e) => e);
      expect(err).toBeInstanceOf(StorageError);
      expect(err.status).toBe(403);
      expect(err.message).not.toMatch(/KEY|AccessDenied/);
    }
  });
});
