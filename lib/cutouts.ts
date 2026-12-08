import data from "@/data/cutouts.json";

export interface Cutout {
  url: string;
  width: number;
  height: number;
}

const photos = (data as { photos: Record<string, Cutout> }).photos;

export const cutoutFor = (url: string): Cutout | null => photos[url] ?? null;
