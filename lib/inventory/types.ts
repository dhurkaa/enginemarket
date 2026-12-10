import type { Grade } from "@/config/site";

export type Fuel = "petrol" | "diesel" | "hybrid" | "electric";
export const FUELS: Fuel[] = ["petrol", "diesel", "hybrid", "electric"];

export type ListingKind = "complete_engine" | "long_block" | "short_block" | "cylinder_head" | "crankshaft" | "components" | "unknown";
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
  /** Invented for demo mode (lib/demo.ts). Always an example record too. */
  isDemo?: boolean;
  reservable: boolean;
  featured: number | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
}

export interface Shown<T> {
  value: T | null;
  status: Verification;
}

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
  makes?: string[];
  fuel?: Fuel;
  fuels?: Fuel[];
  kind?: ListingKind;
  kinds?: ListingKind[];
  /** Engine families by their short name, e.g. "B58": the part of the family text before " · ". */
  families?: string[];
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
  /** Engine families among the public listings, most listings first. */
  families: { value: string; count: number }[];
  hasPrices: boolean;
  total: number;
  inStock: number;
}
