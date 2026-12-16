import { engineReference } from "@/content/engines.en";
import { CarPicker, type Preview } from "@/components/car-picker";
import { summarise } from "@/lib/inventory/summary";
import type { PublicEngine } from "@/lib/inventory/types";
import type { CarMake } from "@/lib/inventory/car-tree";

/** Show an example listing for the focused factory family. The car tree alone determines the
 * results and counts. Missing or incomplete photography never changes a model's destination. */
export function CarFinder({ makes, stock = [] }: { makes: CarMake[]; stock?: PublicEngine[] }) {
  const previews: Record<string, Preview> = {};
  for (const engine of stock) {
    if (!engine.photos[0] || engine.photos[0].url.startsWith("/demo/")) continue;
    const reference = engineReference(engine.manufacturer, engine.code);
    if (!reference) continue;
    const { photo, code, maker, kind, href, priceEur, startingFromEur } = summarise(engine);
    const current = previews[reference.name];
    if (current && (current.kind === "complete_engine" || kind !== "complete_engine")) continue;
    previews[reference.name] = { photo, code, maker, kind, href, priceEur, startingFromEur };
  }
  return <CarPicker makes={makes} previews={previews} />;
}
