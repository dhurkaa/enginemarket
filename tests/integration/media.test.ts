// Listing photographs: what an upload may be, and where its bytes are kept. Runs against the real database
// (PGlite, or PostgreSQL with TEST_DATABASE_URL) and, for object storage, a stand-in S3 server on this machine
// that checks every request's signature the way the real service would.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import sharp from "sharp";
import type { Db } from "@/lib/db";
import { signV4 } from "@/lib/storage/s3";

type Media = typeof import("@/lib/media");
type Repo = typeof import("@/lib/inventory/repo");
let media: Media;
let repo: Repo;
let db: Db;

const ENGINE = "em-0001";
const KEYS = { id: "TESTKEY", secret: "test-secret-key", region: "eu-test-1", bucket: "em-photos" };

// --- a stand-in for S3 --------------------------------------------------------------------------------------
const objects = new Map<string, { bytes: Buffer; type: string }>();
const seen: { method: string; path: string; signed: boolean }[] = [];
let server: http.Server;
let endpoint = "";
let failNext: number | null = null;

function signatureHolds(req: http.IncomingMessage, body: Buffer): boolean {
  const auth = String(req.headers.authorization ?? "");
  const m = auth.match(/^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d{8})\/([^/]+)\/s3\/aws4_request, SignedHeaders=([^,]+), Signature=([0-9a-f]{64})$/);
  if (!m || m[1] !== KEYS.id || m[3] !== KEYS.region) return false;
  const payloadHash = String(req.headers["x-amz-content-sha256"]);
  if (payloadHash !== createHash("sha256").update(body).digest("hex")) return false;
  const stamp = String(req.headers["x-amz-date"]);
  const now = new Date(`${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}T${stamp.slice(9, 11)}:${stamp.slice(11, 13)}:${stamp.slice(13, 15)}Z`);
  const extra = Object.fromEntries(
    m[4]
      .split(";")
      .filter((h) => !["host", "x-amz-date", "x-amz-content-sha256"].includes(h))
      .map((h) => [h, String(req.headers[h])]),
  );
  // Recomputed from what actually arrived: headers changed on the way would not match.
  const expected = signV4({
    method: req.method!,
    url: new URL(req.url!, `http://${req.headers.host}`),
    headers: extra,
    payloadHash,
    accessKeyId: KEYS.id,
    secretAccessKey: KEYS.secret,
    region: KEYS.region,
    now,
  });
  return expected.authorization === auth;
}

beforeAll(async () => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const signed = signatureHolds(req, body);
      const path = decodeURIComponent(new URL(req.url!, "http://x").pathname);
      seen.push({ method: req.method!, path, signed });
      if (!signed) return res.writeHead(403).end("<Error><Code>SignatureDoesNotMatch</Code></Error>");
      if (failNext) {
        const status = failNext;
        failNext = null;
        return res.writeHead(status).end("<Error><Code>InternalError</Code></Error>");
      }
      if (req.method === "PUT") {
        objects.set(path, { bytes: body, type: String(req.headers["content-type"]) });
        return res.writeHead(200).end();
      }
      if (req.method === "GET") {
        const o = objects.get(path);
        return o ? res.writeHead(200, { "content-type": o.type }).end(o.bytes) : res.writeHead(404).end("<Error><Code>NoSuchKey</Code></Error>");
      }
      if (req.method === "DELETE") {
        objects.delete(path);
        return res.writeHead(204).end();
      }
      res.writeHead(405).end();
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  db = await (await import("@/lib/db")).getDb();
  media = await import("@/lib/media");
  repo = await import("@/lib/inventory/repo");
});
afterAll(() => new Promise<void>((done) => server.close(() => done())));

const useS3 = (prefix = "listings/") =>
  Object.assign(process.env, {
    MEDIA_STORE: "s3",
    S3_ENDPOINT: endpoint,
    S3_REGION: KEYS.region,
    S3_BUCKET: KEYS.bucket,
    S3_ACCESS_KEY_ID: KEYS.id,
    S3_SECRET_ACCESS_KEY: KEYS.secret,
    S3_PREFIX: prefix,
  });
const useDatabase = () => {
  process.env.MEDIA_STORE = "";
};

const file = (bytes: Buffer | string, name: string, type: string) => new File([typeof bytes === "string" ? Buffer.from(bytes) : new Uint8Array(bytes)], name, { type });
const photo = (width = 2400, height = 1600) =>
  sharp({ create: { width, height, channels: 3, background: { r: 30, g: 90, b: 160 } } })
    .jpeg()
    .toBuffer();
const row = async (id: string) =>
  (
    await db.query<{ store: string; has_bytes: boolean; size: number; width: number }>("select store, bytes is not null as has_bytes, size, width from media_blobs where id = $1", [
      id,
    ])
  ).rows[0];

describe("what an upload may be", () => {
  it("stores a photograph as a new JPEG of its own making, within 2000 pixels", async () => {
    useDatabase();
    const original = await photo();
    const stored = await media.storeUpload(file(original, "engine.jpg", "image/jpeg"));
    expect(stored.url).toBe(`/media/${stored.id}`);
    expect([stored.width, stored.height]).toEqual([2000, 1333]);
    const back = (await media.readBlob(stored.id))!;
    expect(back.type).toBe("image/jpeg");
    expect(back.bytes.subarray(0, 3).toString("hex")).toBe("ffd8ff");
    expect(back.bytes.equals(original)).toBe(false);
    expect(back.sha256).toBe(createHash("sha256").update(back.bytes).digest("hex"));
  });

  it("refuses what is not a photograph: script in SVG, HTML, text, an empty file", async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(document.cookie)</script><rect width="10" height="10"/></svg>`;
    const cases: [File, RegExp][] = [
      [file(svg, "logo.svg", "image/svg+xml"), /JPEG, PNG, WebP, HEIC or AVIF/],
      [file(svg, "logo.jpg", "image/jpeg"), /JPEG, PNG, WebP, HEIC or AVIF/],
      [file("<!doctype html><script>alert(1)</script>", "photo.jpg", "image/jpeg"), /not a readable image/],
      [file("just some text", "photo.png", "image/png"), /not a readable image/],
      [file("", "empty.jpg", "image/jpeg"), /empty/],
    ];
    const before = (await db.query<{ n: number }>("select count(*)::int as n from media_blobs")).rows[0].n;
    for (const [f, why] of cases) await expect(media.storeUpload(f), f.name).rejects.toThrow(why);
    expect((await db.query<{ n: number }>("select count(*)::int as n from media_blobs")).rows[0].n).toBe(before);
  });

  it("keeps nothing that rides along with a real photograph: appended script, metadata, location", async () => {
    const withExif = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#888" } })
      .withExif({ IFD0: { Copyright: "SECRET-OWNER-NAME", ImageDescription: "<script>alert(1)</script>" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "48/1 8/1 0/1" } })
      .jpeg()
      .toBuffer();
    const polyglot = Buffer.concat([withExif, Buffer.from("\n<script>alert('still here')</script>\n<?php system($_GET['c']); ?>")]);
    expect(polyglot.toString("latin1")).toContain("SECRET-OWNER-NAME");

    const stored = await media.storeUpload(file(polyglot, "engine.jpg", "image/jpeg"));
    const text = (await media.readBlob(stored.id))!.bytes.toString("latin1");
    for (const leftover of ["<script>", "<?php", "SECRET-OWNER-NAME", "still here", "GPS"]) expect(text, leftover).not.toContain(leftover);
    const meta = await sharp((await media.readBlob(stored.id))!.bytes).metadata();
    expect(meta.exif).toBeUndefined();
  });

  it("refuses an image that would decode to more than 50 megapixels, and a file over 12 MB", async () => {
    // 8000 x 7000 of one colour compresses to a few hundred kilobytes: small file, enormous picture.
    const bomb = await sharp({ create: { width: 8000, height: 7000, channels: 3, background: "#000" } })
      .png({ compressionLevel: 9 })
      .toBuffer();
    expect(bomb.length).toBeLessThan(2 * 1024 * 1024);
    await expect(media.storeUpload(file(bomb, "bomb.png", "image/png"))).rejects.toThrow(/50 megapixels|not a readable image/);
    await expect(media.storeUpload(file(Buffer.alloc(12 * 1024 * 1024 + 1), "big.jpg", "image/jpeg"))).rejects.toThrow(/larger than 12 MB/);
  });
});

describe("where the bytes are kept", () => {
  it("keeps them in the database by default", async () => {
    useDatabase();
    const stored = await media.storeUpload(file(await photo(600, 400), "a.jpg", "image/jpeg"));
    expect(await row(stored.id)).toMatchObject({ store: "database", has_bytes: true, width: 600 });
    expect(media.mediaStore().name).toBe("database");
  });

  it("with MEDIA_STORE=s3 sends them to object storage, signed, and keeps only the record", async () => {
    useS3();
    seen.length = 0;
    const stored = await media.storeUpload(file(await photo(900, 600), "b.jpg", "image/jpeg"));
    const key = `/${KEYS.bucket}/listings/${stored.id}.jpg`;
    expect(await row(stored.id)).toMatchObject({ store: "s3", has_bytes: false, width: 900 });
    expect(objects.get(key)!.type).toBe("image/jpeg");
    expect(seen).toEqual([{ method: "PUT", path: key, signed: true }]);

    const back = (await media.readBlob(stored.id))!;
    expect(back.bytes.equals(objects.get(key)!.bytes)).toBe(true);
    expect(back.sha256).toBe(createHash("sha256").update(back.bytes).digest("hex"));
    expect(stored.url).toBe(`/media/${stored.id}`);
  });

  it("serves photographs from both places side by side, whatever new uploads use", async () => {
    useDatabase();
    const inDb = await media.storeUpload(file(await photo(500, 500), "c.jpg", "image/jpeg"));
    useS3();
    const inS3 = await media.storeUpload(file(await photo(500, 500), "d.jpg", "image/jpeg"));
    // Uploads go back to the database; the storage settings stay, so the earlier S3 photograph is still read.
    process.env.MEDIA_STORE = "database";
    expect(await media.readBlob(inDb.id)).not.toBeNull();
    expect(await media.readBlob(inS3.id)).not.toBeNull();
  });

  it("removing a photo from a listing removes its object too; deleting what the storage has lost does not fail", async () => {
    useS3();
    const stored = await media.storeUpload(file(await photo(400, 300), "e.jpg", "image/jpeg"));
    const key = `/${KEYS.bucket}/listings/${stored.id}.jpg`;
    const p = await repo.addPhoto(ENGINE, { url: stored.url, blobId: stored.id, alt: "test", width: stored.width, height: stored.height });
    const photoId = (await db.query<{ id: string }>("select id from engine_photos where blob_id = $1", [stored.id])).rows[0].id;
    void p;
    expect(objects.has(key)).toBe(true);

    await repo.removePhoto(ENGINE, photoId);
    expect(objects.has(key)).toBe(false);
    expect(await row(stored.id)).toBeUndefined();
    expect(await media.readBlob(stored.id)).toBeNull();

    // A second photo whose object the storage refuses to delete: the listing is still cleaned up.
    const second = await media.storeUpload(file(await photo(400, 300), "f.jpg", "image/jpeg"));
    await repo.addPhoto(ENGINE, { url: second.url, blobId: second.id, alt: "test", width: second.width, height: second.height });
    const secondPhoto = (await db.query<{ id: string }>("select id from engine_photos where blob_id = $1", [second.id])).rows[0].id;
    failNext = 500;
    await expect(repo.removePhoto(ENGINE, secondPhoto)).resolves.toBeUndefined();
    expect(await row(second.id)).toBeUndefined();
  });

  it("a storage failure during upload leaves no record, and a record that cannot be written leaves no object", async () => {
    useS3();
    const before = (await db.query<{ n: number }>("select count(*)::int as n from media_blobs")).rows[0].n;
    failNext = 503;
    await expect(media.storeUpload(file(await photo(300, 300), "g.jpg", "image/jpeg"))).rejects.toThrow(/status 503/);
    expect((await db.query<{ n: number }>("select count(*)::int as n from media_blobs")).rows[0].n).toBe(before);

    const count = objects.size;
    await db.query("alter table media_blobs add constraint test_refuse_all check (size < 0) not valid");
    try {
      await expect(media.storeUpload(file(await photo(300, 300), "h.jpg", "image/jpeg"))).rejects.toThrow();
    } finally {
      await db.query("alter table media_blobs drop constraint test_refuse_all");
    }
    expect(objects.size).toBe(count);
  });

  it("refuses to upload when S3 is chosen but not fully configured, and never to a wrongly signed request", async () => {
    useS3();
    process.env.S3_BUCKET = "";
    await expect(media.storeUpload(file(await photo(300, 300), "i.jpg", "image/jpeg"))).rejects.toThrow(/settings are incomplete/);
    useS3();
    process.env.S3_SECRET_ACCESS_KEY = "not-the-key";
    seen.length = 0;
    await expect(media.storeUpload(file(await photo(300, 300), "j.jpg", "image/jpeg"))).rejects.toThrow(/status 403/);
    expect(seen[0]).toMatchObject({ method: "PUT", signed: false });
    useDatabase();
  });
});
