/**
 * The rules that decide what a buyer may see. Pure functions, shared by pages, API routes and tests.
 */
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

/** A price is real only when an administrator entered a fixed amount and marked it verified. */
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
 * A binding hold is offered only when the business switched holds on, the listing is marked reservable,
 * is in stock and has a verified price. Everything else goes through an enquiry.
 */
export function canReserve(e: Engine, reservedUntil: string | null): boolean {
  return (
    site.features.reservations &&
    e.publication === "published" &&
    e.reservable &&
    e.stockStatus === "available" &&
    reservedUntil == null &&
    verifiedPrice(e) !== null
  );
}

/** Whether a listing may be seen by the public at all. */
export const isPublic = (e: Pick<Engine, "publication" | "isExample">) => e.publication === "published" && !e.isExample;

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

/** Problems that block publishing. Warnings (open review flags) do not block, but the admin sees them. */
export function publishProblems(e: Engine): string[] {
  const out: string[] = [];
  if (!e.manufacturer.trim()) out.push("Manufacturer is missing.");
  if (!e.code.trim()) out.push("Engine code is missing.");
  if (e.isExample) out.push("This is an invented example record. Replace its data and untick 'example' first.");
  if (!isPublicStatus(statusOf(e, "code"))) out.push("The engine code is still pending verification.");
  if (e.listingKind === "unknown") out.push("Say what the listing is (complete engine, cylinder head, …).");
  if (e.price.mode === "fixed" && statusOf(e, "price") !== "verified") out.push("A fixed price must be marked verified, or set the price to 'on request'.");
  return out;
}
