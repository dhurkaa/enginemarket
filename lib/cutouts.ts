/**
 * Backdrop-free versions of catalogue photographs, for the dark hero and product stage. Written by
 * scripts/cutouts.mjs; a photo without an entry (a workshop shot, or one uploaded in the admin since) is
 * shown as it is.
 */
import data from "@/data/cutouts.json";

export interface Cutout {
  url: string;
  width: number;
  height: number;
}

const photos = (data as { photos: Record<string, Cutout> }).photos;

export const cutoutFor = (url: string): Cutout | null => photos[url] ?? null;
