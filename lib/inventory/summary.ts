import { cutoutFor } from "@/lib/cutouts";
import { displayCode, enginePath, splitFamily } from "@/lib/format";
import type { Condition, ListingKind, PublicEngine, StockStatus } from "./types";

/** What a card, a row or the compare tray needs to show a listing. Public values only. */
export interface EngineSummary {
  id: string;
  href: string;
  maker: string;
  code: string;
  label: string;
  series: string | null;
  detail: string | null;
  kind: ListingKind | null;
  photo: { src: string; alt: string; cut: boolean } | null;
  stock: StockStatus | "reserved";
  priceEur: number | null;
  /** The advertised "Starting from" amount in euros; null when an exact price is shown or none is set. */
  startingFromEur: number | null;
  displacementCc: number | null;
  condition: Condition | null;
  mileageKm: number | null;
}

export function summarise(e: PublicEngine): EngineSummary {
  const photo = e.photos[0];
  const cut = photo ? cutoutFor(photo.url) : null;
  const { series, detail } = splitFamily(e.family);
  const code = displayCode(e.code);
  return {
    id: e.id,
    href: enginePath(e),
    maker: e.manufacturer,
    code,
    label: `${e.manufacturer} ${code}`,
    series,
    detail,
    kind: e.listingKind.value,
    photo: photo ? { src: cut?.url ?? photo.url, alt: photo.alt, cut: Boolean(cut) } : null,
    stock: e.reservedUntil ? "reserved" : e.stockStatus,
    priceEur: e.price?.amountEur ?? null,
    startingFromEur: e.startingPriceCents != null ? e.startingPriceCents / 100 : null,
    displacementCc: e.displacementCc.value,
    condition: e.condition.value,
    mileageKm: e.mileageKm.value,
  };
}
