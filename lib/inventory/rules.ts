import { demoMode } from "@/lib/demo";
import { site } from "@/config/site";
import type { Engine, PublicEngine, Shown, VerifiableField, Verification } from "./types";
import { PUBLIC_VERIFICATIONS } from "./types";

export const statusOf = (e: Pick<Engine, "fieldStatus">, field: VerifiableField): Verification => e.fieldStatus[field] ?? "pending";

export const isPublicStatus = (s: Verification) => PUBLIC_VERIFICATIONS.includes(s);

function shown<T>(e: Engine, field: VerifiableField, value: T | null | undefined): Shown<T> {
  const status = statusOf(e, field);
  const v = value === undefined ? null : value;
  return { value: isPublicStatus(status) ? v : null, status };
}

export function verifiedPrice(e: Engine): PublicEngine["price"] {
  if (e.price.mode !== "fixed") return null;
  if (e.price.amountEur == null || !(e.price.amountEur > 0)) return null;
  if (statusOf(e, "price") !== "verified") return null;
  const vatShown = statusOf(e, "vat") === "verified" && e.price.vatIncluded != null;
  return {
    amountEur: e.price.amountEur,
    vatIncluded: vatShown ? e.price.vatIncluded : null,
    vatRate: vatShown ? e.price.vatRate : null,
    vatShown,
  };
}

/**
 * The advertised "Starting from" amount, in cents. Public only when the listing has no exact verified
 * price (an exact price *is* the price) and an administrator has set the amount. Never derived, never
 * invented: null means the storefront says "price on request".
 */
export function startingPrice(e: Engine): number | null {
  if (verifiedPrice(e) !== null) return null;
  // publishProblems is also reached with editor input spread over a new record, which has no pricing yet.
  const cents = e.pricing?.startingPriceCents;
  return cents != null && Number.isInteger(cents) && cents > 0 ? cents : null;
}

export function canReserve(e: Engine, reservedUntil: string | null): boolean {
  return site.features.reservations && e.publication === "published" && e.reservable && e.stockStatus === "available" && reservedUntil == null && verifiedPrice(e) !== null;
}

/** Shown on the storefront. In demo mode that is the demo listings and nothing else; in a shop, never an example record. */
export const isPublic = (e: Pick<Engine, "publication" | "isExample" | "isDemo">) => e.publication === "published" && (demoMode() ? e.isDemo === true : !e.isExample);

export function toPublic(e: Engine, reservedUntil: string | null = null): PublicEngine {
  const fitmentOk = isPublicStatus(statusOf(e, "fitment"));
  return {
    id: e.id,
    sku: e.sku,
    slug: e.slug,
    manufacturer: e.manufacturer,
    code: e.code,
    codeStatus: statusOf(e, "code"),
    aliases: e.aliases,
    family: e.family,
    listingKind: shown(e, "listingKind", e.listingKind === "unknown" ? null : e.listingKind),
    fuel: shown(e, "fuel", e.fuel),
    displacementCc: shown(e, "displacement", e.displacementCc),
    powerKw: shown(e, "power", e.powerKw),
    mileageKm: shown(e, "mileage", e.mileageKm),
    condition: shown(e, "condition", e.condition === "unknown" ? null : e.condition),
    testStatus: shown(e, "testStatus", e.testStatus === "unknown" ? null : e.testStatus),
    grade: site.features.gradesConfirmed ? shown(e, "grade", e.grade) : { value: null, status: "pending" },
    stockStatus: reservedUntil && e.stockStatus === "available" ? "reserved" : e.stockStatus,
    price: verifiedPrice(e),
    startingPriceCents: startingPrice(e),
    donor: shown(e, "donor", e.donor),
    included: shown(e, "included", e.included.length ? e.included : null),
    inspection: shown(e, "inspection", e.inspection),
    documents: e.documents.filter((d) => d.status === "verified"),
    fitments: fitmentOk ? e.fitments.filter((f) => isPublicStatus(f.status)) : [],
    photos: e.photos,
    hasOpenFlags: e.reviewFlags.length > 0,
    reservedUntil,
    canReserve: canReserve(e, reservedUntil),
    updatedAt: e.updatedAt,
  };
}

export function publishProblems(e: Engine): string[] {
  const out: string[] = [];
  if (!e.manufacturer.trim()) out.push("Manufacturer is missing.");
  if (!e.code.trim()) out.push("Engine code is missing.");
  if (e.isDemo) out.push("This is a demo listing, invented for showing the shop. It can never be published as stock.");
  else if (e.isExample) out.push("This is an invented example record. Replace its data and untick 'example' first.");
  if (!isPublicStatus(statusOf(e, "code"))) out.push("The engine code is still pending verification.");
  if (e.listingKind === "unknown") out.push("Say what the listing is (complete engine, cylinder head, …).");
  if (e.price.mode === "fixed" && statusOf(e, "price") !== "verified") out.push("A fixed price must be marked verified, or set the price to 'on request'.");
  // Every NEWLY published listing carries a genuine, administrator-approved amount: either the exact
  // verified price or a public starting price. A listing that has been published before keeps its state —
  // unpublishing to fix a photo must not strand it — and the missing-price filter on /admin/pricing names
  // every published listing without an amount until the team resolves each one.
  if (e.publication !== "published" && !e.publishedAt && verifiedPrice(e) === null && startingPrice(e) === null)
    out.push("Set a public starting price (or a verified fixed price) under Pricing before publishing.");
  return out;
}
