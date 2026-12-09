import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { cutoutFor } from "@/lib/cutouts";
import { readBlob } from "@/lib/media";

/**
 * The photograph for a listing's share image, as a data URL the image renderer can embed. A cut-out of the
 * engine (transparent background) is preferred where one exists; otherwise the photograph itself, cropped.
 * Photographs live in two places: files shipped with the site (/engines, /cutouts) and uploads in the
 * database (/media/<id>). Nothing else is ever read: the path is checked against those three roots.
 */

const PUBLIC_ROOTS = ["/engines/", "/cutouts/"];

async function bytesOf(url: string): Promise<Buffer | null> {
  const media = url.match(/^\/media\/([0-9a-f-]{36})$/);
  if (media) return (await readBlob(media[1]))?.bytes ?? null;
  if (!PUBLIC_ROOTS.some((r) => url.startsWith(r)) || url.includes("..") || url.includes("\\")) return null;
  const root = path.join(process.cwd(), "public");
  const file = path.join(root, url);
  if (!file.startsWith(root + path.sep)) return null;
  return fs.readFile(file).catch(() => null);
}

export async function shareImageSource(photoUrl: string | null): Promise<{ src: string; cutout: boolean } | null> {
  if (!photoUrl) return null;
  try {
    const cut = cutoutFor(photoUrl);
    const cutBytes = cut ? await bytesOf(cut.url) : null;
    if (cutBytes) {
      const png = await sharp(cutBytes).resize({ width: 640, height: 560, fit: "inside" }).png().toBuffer();
      return { src: `data:image/png;base64,${png.toString("base64")}`, cutout: true };
    }
    const bytes = await bytesOf(photoUrl);
    if (!bytes) return null;
    const jpg = await sharp(bytes).resize({ width: 640, height: 630, fit: "cover" }).jpeg({ quality: 82 }).toBuffer();
    return { src: `data:image/jpeg;base64,${jpg.toString("base64")}`, cutout: false };
  } catch {
    // A share image without its photograph is still a share image.
    return null;
  }
}
