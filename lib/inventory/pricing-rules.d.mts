import type { Condition, OfferConfiguration } from "./types";

export const BULK_OPS: readonly ["increase_pct", "decrease_pct", "increase_eur", "decrease_eur", "set", "copy_cost"];
export type BulkOp = (typeof BULK_OPS)[number];
export const BULK_OP_LABEL: Record<BulkOp, string>;

export function applyBulk(
  op: string,
  value: number | string,
  row: { startingCents: number | null; costCents: number | null },
): { cents: number; problem?: undefined } | { problem: string; cents?: undefined };

export function normCode(s: unknown): string;
export const OFFER_CONFIGS: readonly string[];
export const OFFER_CONDITIONS: readonly string[];

export interface PlannedOfferRow {
  line: number;
  outcome: "offer" | "refused";
  text: string;
  engineId?: string;
  label?: string;
  configuration?: OfferConfiguration;
  condition?: Condition;
  costCents?: number;
  availability?: string | null;
  notes?: string | null;
  sourceRef?: string;
  ambiguous?: boolean;
  reviewNote?: string | null;
}

export function planSupplierSheet(
  text: string,
  engines: { id: string; code: string; aliases?: string[]; manufacturer: string; listingKind?: string; publication?: string; isExample?: boolean }[],
): PlannedOfferRow[];
