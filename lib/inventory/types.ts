/**
 * The inventory model. Unknown is never zero: every measurable value is `number | null`, and every
 * value a buyer could rely on carries its own verification status.
 */
import type { Grade } from "@/config/site";

export type Fuel = "petrol" | "diesel" | "hybrid" | "electric";
export const FUELS: Fuel[] = ["petrol", "diesel", "hybrid", "electric"];

/** What the listing physically is. A cylinder head is never advertised as an engine. */
export type ListingKind =
  | "complete_engine"
  | "long_block"
  | "short_block"
  | "cylinder_head"
  | "crankshaft"
  | "components"
  | "unknown";
export const LISTING_KINDS: ListingKind[] = ["complete_engine", "long_block", "short_block", "cylinder_head", "crankshaft", "components", "unknown"];

export type Condition = "new" | "used" | "remanufactured" | "unknown";
export const CONDITIONS: Condition[] = ["new", "used", "remanufactured", "unknown"];

export type TestStatus = "tested" | "untested" | "unknown";
export const TEST_STATUSES: TestStatus[] = ["tested", "untested", "unknown"];

export type StockStatus = "available" | "on_request" | "reserved" | "sold" | "unavailable";
export const STOCK_STATUSES: StockStatus[] = ["available", "on_request", "reserved", "sold", "unavailable"];

export type Publication = "draft" | "review" | "published" | "archived";
export const PUBLICATIONS: Publication[] = ["draft", "review", "published", "archived"];

export type PriceMode = "on_request" | "fixed";

/**
 * How far a value can be trusted.
 * - verified: checked by an authorised administrator against the part or its documents
 * - client_stated: the supplier's own statement (e.g. a photo folder note), not yet checked
 * - reference: the manufacturer's published figure for this engine code, not measured on this unit
 * - pending: entered but not checked: never shown publicly
 * - flagged: doubt raised: never shown publicly
 */
export type Verification = "verified" | "client_stated" | "reference" | "pending" | "flagged";
export const VERIFICATIONS: Verification[] = ["verified", "client_stated", "reference", "pending", "flagged"];
export const PUBLIC_VERIFICATIONS: Verification[] = ["verified", "client_stated", "reference"];

export const VERIFIABLE_FIELDS = [
  "code",
  "listingKind",
  "fuel",
  "displacement",
  "power",
  "mileage",
  "condition",
  "testStatus",
  "grade",
  "price",
  "vat",
  "donor",
  "included",
  "inspection",
  "fitment",
] as const;
export type VerifiableField = (typeof VERIFIABLE_FIELDS)[number];
export type FieldStatus = Partial<Record<VerifiableField, Verification>>;

export interface Price {
  mode: PriceMode;
  /** Only meaningful when mode is "fixed". Never 0 as a stand-in for unknown. */
  amountEur: number | null;
  vatIncluded: boolean | null;
  vatRate: number | null;
}

export interface Donor {
  make: string | null;
  model: string | null;
  year: number | null;
  vinLast6: string | null;
}

export interface InspectionCheck {
  label: string;
  pass: boolean;
  note?: string;
}

export interface Inspection {
  /** Measured compression per cylinder in bar; empty when not measured. */
  compressionBar: number[];
  specMinBar: number | null;
  specNominalBar: number | null;
  measuredAt: string | null;
  checks: InspectionCheck[];
}

export interface EngineDocument {
  label: string;
  kind: "inspection_report" | "mileage_proof" | "invoice" | "photo_proof" | "other";
  url: string | null;
  status: Verification;
}

export interface Fitment {
  id?: number;
  make: string;
  model: string;
  yearFrom: number | null;
  yearTo: number | null;
  note: string | null;
  status: Verification;
}

export interface Photo {
  id: string;
  url: string;
  alt: string;
  role: "view" | "identification" | "detail";
  width: number | null;
  height: number | null;
  position: number;
}

export interface ReviewFlag {
  field: string;
  message: string;
  raisedAt: string;
}

/** The full record, as the admin sees it. */
export interface Engine {
  id: string;
  sku: string;
  slug: string;
  manufacturer: string;
  code: string;
  aliases: string[];
  family: string | null;
  listingKind: ListingKind;
  fuel: Fuel | null;
  displacementCc: number | null;
  powerKw: number | null;
  mileageKm: number | null;
  condition: Condition;
  testStatus: TestStatus;
  grade: Grade | null;
  stockStatus: StockStatus;
  price: Price;
  donor: Donor | null;
  included: string[];
  inspection: Inspection | null;
  documents: EngineDocument[];
  fitments: Fitment[];
  photos: Photo[];
  fieldStatus: FieldStatus;
  reviewFlags: ReviewFlag[];
  clientNotes: string | null;
  internalNotes: string | null;
  publication: Publication;
  isExample: boolean;
  reservable: boolean;
  featured: number | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
}

/** A value as the public may see it: the value only when its status allows, with the status for labelling. */
export interface Shown<T> {
  value: T | null;
  status: Verification;
}

/**
 * The public projection. Internal notes are gone and every unverified value is already null, so a
 * component cannot show what it never receives.
 */
export interface PublicEngine {
  id: string;
  sku: string;
  slug: string;
  manufacturer: string;
  code: string;
  codeStatus: Verification;
  aliases: string[];
  family: string | null;
  listingKind: Shown<ListingKind>;
  fuel: Shown<Fuel>;
  displacementCc: Shown<number>;
  powerKw: Shown<number>;
  mileageKm: Shown<number>;
  condition: Shown<Condition>;
  testStatus: Shown<TestStatus>;
  grade: Shown<Grade>;
  stockStatus: StockStatus;
  /** Present only for a verified fixed price. */
  price: { amountEur: number; vatIncluded: boolean | null; vatRate: number | null; vatShown: boolean } | null;
  donor: Shown<Donor>;
  included: Shown<string[]>;
  inspection: Shown<Inspection>;
  documents: EngineDocument[];
  fitments: Fitment[];
  photos: Photo[];
  hasOpenFlags: boolean;
  reservedUntil: string | null;
  canReserve: boolean;
  updatedAt: string;
}

export type SortKey = "relevance" | "newest" | "code" | "price-asc" | "price-desc";
export const SORT_KEYS: SortKey[] = ["relevance", "newest", "code", "price-asc", "price-desc"];

export interface StockQuery {
  q?: string;
  make?: string;
  /** Several manufacturers at once (the catalogue groups Mercedes-Benz and Mercedes-AMG). */
  makes?: string[];
  fuel?: Fuel;
  kind?: ListingKind;
  /** Several listing kinds at once (the catalogue's "Components" is every kind but a complete engine). */
  kinds?: ListingKind[];
  availability?: "in_stock";
  sort?: SortKey;
  page?: number;
}

export interface StockPage {
  items: PublicEngine[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
}

export interface Facets {
  makes: { value: string; count: number }[];
  fuels: { value: Fuel; count: number }[];
  kinds: { value: ListingKind; count: number }[];
  /** True only when at least one published listing has a verified price: price sorting appears then. */
  hasPrices: boolean;
  total: number;
}
