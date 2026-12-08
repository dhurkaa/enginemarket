import "server-only";
import { createHash } from "node:crypto";
import sharp, { type Metadata as SharpMeta } from "sharp";
import { getDb } from "@/lib/db";

export const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
const ACCEPTED = new Set(["jpeg", "png", "webp", "heif", "avif"]);
/** A small file can still decode to an enormous image ("decompression bomb"): refuse above 50 megapixels. */
const MAX_PIXELS = 50_000_000;

export class UploadError extends Error {}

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
  const db = await getDb();
  const { rows } = await db.query<{ id: string }>(
    "insert into media_blobs (content_type, bytes, sha256, size, width, height) values ('image/jpeg', $1, $2, $3, $4, $5) returning id",
    [out.data, createHash("sha256").update(out.data).digest("hex"), out.data.length, out.info.width, out.info.height],
  );
  const id = rows[0].id;
  return { id, url: `/media/${id}`, width: out.info.width, height: out.info.height };
}

export async function readBlob(id: string): Promise<{ bytes: Buffer; type: string; sha256: string } | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const db = await getDb();
  const { rows } = await db.query<{ bytes: Uint8Array; content_type: string; sha256: string }>(
    "select bytes, content_type, sha256 from media_blobs where id = $1",
    [id],
  );
  if (!rows.length) return null;
  return { bytes: Buffer.from(rows[0].bytes), type: rows[0].content_type, sha256: rows[0].sha256 };
}
