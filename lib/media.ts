import "server-only";
import { createHash, randomUUID } from "node:crypto";
import sharp, { type Metadata as SharpMeta } from "sharp";
import { getDb, type Queryable } from "@/lib/db";
import { log } from "@/lib/log";
import { s3Client, s3Config, type ObjectStore } from "@/lib/storage/s3";

export const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
const ACCEPTED = new Set(["jpeg", "png", "webp", "heif", "avif"]);
/** A small file can still decode to an enormous image ("decompression bomb"): refuse above 50 megapixels. */
const MAX_PIXELS = 50_000_000;

export class UploadError extends Error {}

/**
 * Where the bytes of a new upload go. The database is the default: every server sees it and nothing else
 * has to be set up. MEDIA_STORE=s3 sends them to S3-compatible object storage instead (lib/storage/s3.ts);
 * the record stays in the database either way, and photographs are still served from /media/<id> on this
 * site, so pages, the image optimiser and the Content Security Policy do not change.
 */
export type MediaStore = { name: "database" } | { name: "s3"; objects: ObjectStore };

const keyOf = (id: string) => `${id}.jpg`;

function objectStore(env: Record<string, string | undefined> = process.env): ObjectStore | null {
  const c = s3Config(env);
  return c.ok ? s3Client(c.config) : null;
}

export function mediaStore(env: Record<string, string | undefined> = process.env): MediaStore {
  if ((env.MEDIA_STORE ?? "").trim() !== "s3") return { name: "database" };
  const objects = objectStore(env);
  if (!objects) throw new UploadError("Photo storage is set to S3 but its settings are incomplete.");
  return { name: "s3", objects };
}

export async function storeUpload(file: File): Promise<{ id: string; url: string; width: number; height: number }> {
  if (file.size === 0) throw new UploadError("The file is empty.");
  if (file.size > MAX_UPLOAD_BYTES) throw new UploadError("The file is larger than 12 MB.");
  const input = Buffer.from(await file.arrayBuffer());
  let meta: SharpMeta;
  try {
    meta = await sharp(input, { limitInputPixels: MAX_PIXELS }).metadata();
  } catch {
    throw new UploadError("The file is not a readable image.");
  }
  if (!meta.format || !ACCEPTED.has(meta.format)) throw new UploadError("Use a JPEG, PNG, WebP, HEIC or AVIF photograph.");
  if ((meta.width ?? 0) * (meta.height ?? 0) > MAX_PIXELS) throw new UploadError("The photo is larger than 50 megapixels.");
  const out = await sharp(input, { limitInputPixels: MAX_PIXELS })
    .rotate()
    .resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  const sha = createHash("sha256").update(out.data).digest("hex");
  const db = await getDb();
  const store = mediaStore();
  let id: string;
  if (store.name === "s3") {
    // The object first, then the row that points to it: a row without its object would be a broken photo,
    // an object without its row is only wasted space (and is logged).
    id = randomUUID();
    await store.objects.put(keyOf(id), out.data, "image/jpeg");
    try {
      await db.query("insert into media_blobs (id, content_type, bytes, sha256, size, width, height, store) values ($1, 'image/jpeg', null, $2, $3, $4, $5, 's3')", [
        id,
        sha,
        out.data.length,
        out.info.width,
        out.info.height,
      ]);
    } catch (err) {
      await store.objects.remove(keyOf(id)).catch(() => log.warn("stored object left without a record", { key: keyOf(id) }));
      throw err;
    }
  } else {
    const { rows } = await db.query<{ id: string }>(
      "insert into media_blobs (content_type, bytes, sha256, size, width, height) values ('image/jpeg', $1, $2, $3, $4, $5) returning id",
      [out.data, sha, out.data.length, out.info.width, out.info.height],
    );
    id = rows[0].id;
  }
  return { id, url: `/media/${id}`, width: out.info.width, height: out.info.height };
}

/** One photograph's bytes, from wherever its record says they are. */
export async function readBlob(id: string): Promise<{ bytes: Buffer; type: string; sha256: string } | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const db = await getDb();
  const { rows } = await db.query<{ bytes: Uint8Array | null; content_type: string; sha256: string; store: string }>(
    "select bytes, content_type, sha256, store from media_blobs where id = $1",
    [id],
  );
  if (!rows.length) return null;
  const r = rows[0];
  if (r.store === "s3") {
    // Read with the storage settings of today, whatever MEDIA_STORE says new uploads should use.
    const objects = objectStore();
    const bytes = objects ? await objects.get(keyOf(id)) : null;
    if (!bytes) {
      log.error("photograph missing from object storage", undefined, { id });
      return null;
    }
    return { bytes, type: r.content_type, sha256: r.sha256 };
  }
  return r.bytes ? { bytes: Buffer.from(r.bytes), type: r.content_type, sha256: r.sha256 } : null;
}

/**
 * Deletes photograph records inside the caller's transaction and returns what to remove from object storage
 * once that transaction has committed (forgetObjects). Bytes kept in the database go with their row.
 */
export async function deleteBlobs(tx: Queryable, ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const { rows } = await tx.query<{ id: string; store: string }>("delete from media_blobs where id::text = any($1::text[]) returning id, store", [ids]);
  return rows.filter((r) => r.store === "s3").map((r) => r.id);
}

/** After the commit. A failure leaves an unreferenced object behind, never a broken listing; it is logged. */
export async function forgetObjects(ids: string[]) {
  if (!ids.length) return;
  const objects = objectStore();
  for (const id of ids) {
    try {
      if (!objects) throw new Error("object storage is not configured");
      await objects.remove(keyOf(id));
    } catch (err) {
      log.warn("stored object could not be removed", { key: keyOf(id), reason: err instanceof Error ? err.message : "unknown" });
    }
  }
}
