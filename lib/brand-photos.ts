/** The client's photographs used as page heroes (media/assignments.json → "site", built by media:build). */
import manifest from "@/data/media-manifest.json";

export type BrandPhoto = "n55-blocks" | "i3-rex-workshop" | "blocks-on-pallets" | "pistons" | "block-stacks";

export function brandPhoto(name: BrandPhoto): { url: string; alt: string } {
  const p = (manifest.site as Record<string, { url: string; alt: string }>)[name];
  if (!p) throw new Error(`Brand photo ${name} is missing: run npm run media:build`);
  return { url: p.url, alt: p.alt };
}
