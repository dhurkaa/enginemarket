import type { MetadataRoute } from "next";
import { site } from "@/config/site";
import { publicIndex } from "@/lib/inventory/public";
import { legal } from "@/content/legal.en";

export const dynamic = "force-dynamic";
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const page = (path: string, priority: number, changeFrequency: "daily" | "weekly" | "monthly" = "weekly", lastModified: Date = now) => ({
    url: `${site.url}${path}`,
    lastModified,
    changeFrequency,
    priority,
  });
  const engines = await publicIndex().catch(() => []);
  return [
    page("/", 1, "daily"),
    page("/engines", 0.9, "daily"),
    ...engines.map((e) => ({
      ...page(`/engines/${e.slug}`, 0.8, "weekly", new Date(e.updatedAt)),
      ...(e.photo ? { images: [`${site.url}${e.photo}`] } : {}),
    })),
    page("/sourcing", 0.7, "monthly"),
    page("/workshops", 0.6, "monthly"),
    page("/standards", 0.5, "monthly"),
    page("/delivery", 0.5, "monthly"),
    page("/about", 0.5, "monthly"),
    page("/reviews", 0.5, "weekly"),
    page("/contact", 0.5, "monthly"),
    ...Object.keys(legal).map((d) => page(`/legal/${d}`, 0.2, "monthly")),
  ];
}
