export const COLUMNS: string[];
export const LOT: Set<string>;
export type SheetRow = { line: number } & Record<string, string | number>;
export function parseSheet(text: string): SheetRow[];
export function parseEuro(v: unknown): number | null;
export function yesNo(v: unknown): boolean | null;
export function csvCell(v: unknown): string;
export function toCsv(rows: unknown[][]): string;
export interface SheetEngine {
  id: string;
  slug: string;
  manufacturer: string;
  engine_code: string;
  listing_kind: string;
  stock_status: string;
  price_mode: string;
  price_eur: number | string | null;
  vat_included: boolean | null;
  vat_rate: number | string | null;
  publication: string;
  is_example: boolean;
  photos?: number;
}
export function sheetRow(r: SheetEngine, siteUrl: string): (string | number)[];
export interface PriceChange {
  id: string;
  price: number;
  vatIncluded: boolean;
  rate: number;
}
export type PlannedRow =
  | { skip: true }
  | { skip?: undefined; id: string; ok: false; empty: boolean; line: string }
  | { skip?: undefined; id: string; ok: true; empty: false; line: string; change: PriceChange; before: Record<string, unknown> };
export function planRow(r: SheetRow, e: SheetEngine | null): PlannedRow;
