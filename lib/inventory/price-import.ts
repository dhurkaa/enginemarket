import "server-only";
import { invalidate } from "@/lib/cache";
import { getDb } from "@/lib/db";
import { parseSheet, planRow, type PriceChange, type SheetEngine } from "./price-sheet.mjs";

// The price sheet, read in the admin. Two steps, always: first what the sheet would change, shown to the
// person; then, on their confirmation, the same sheet applied. The sheet is read again on the second step
// and every row is checked again against the listing as it is at that moment.

export const MAX_SHEET_BYTES = 512 * 1024;
export const MAX_SHEET_ROWS = 2000;

export interface ImportLine {
  id: string;
  /** "change": the listing gets this price. "empty": no price in the row. "refused": a price that cannot be used, with the reason. */
  outcome: "change" | "empty" | "refused";
  text: string;
}
export interface ImportResult {
  lines: ImportLine[];
  changes: number;
  refused: number;
  empty: number;
  /** True when the changes were written. */
  applied: boolean;
}

export class SheetError extends Error {}

export async function importPriceSheet(text: string, actor: string, apply: boolean): Promise<ImportResult> {
  if (Buffer.byteLength(text, "utf8") > MAX_SHEET_BYTES) throw new SheetError("The sheet is larger than 512 KB. Split it into smaller files.");
  const rows = parseSheet(text);
  if (!rows.length) throw new SheetError("The sheet has no rows under its header line.");
  if (rows.length > MAX_SHEET_ROWS) throw new SheetError(`The sheet has ${rows.length} rows; at most ${MAX_SHEET_ROWS} can be read at once.`);
  if (!("id" in rows[0]) || !("price_eur" in rows[0])) throw new SheetError('The header line must name the columns "id" and "price_eur". Export a sheet to get the right layout.');

  const db = await getDb();
  const run = async (q: Pick<typeof db, "query">) => {
    const lines: ImportLine[] = [];
    const plan: { change: PriceChange; before: Record<string, unknown> }[] = [];
    const seen = new Set<string>();
    for (const r of rows) {
      const id = String(r.id ?? "")
        .trim()
        .toLowerCase();
      const e = id
        ? ((
            await q.query<SheetEngine>(
              `select id, slug, engine_code, manufacturer, publication, is_example, listing_kind, stock_status, price_mode, price_eur, vat_included, vat_rate
                 from engines where id = $1${apply ? " for update" : ""}`,
              [id],
            )
          ).rows[0] ?? null)
        : null;
      const p = planRow(r, e);
      if (p.skip) continue;
      if (seen.has(p.id)) {
        lines.push({ id: p.id, outcome: "refused", text: `line ${r.line} (${p.id}): NOT CHANGED — this listing is in the sheet twice; only its first row counts` });
        continue;
      }
      seen.add(p.id);
      lines.push({ id: p.id, outcome: p.ok ? "change" : p.empty ? "empty" : "refused", text: p.line });
      if (p.ok) plan.push({ change: p.change, before: p.before });
    }
    if (apply) {
      for (const { change, before } of plan) {
        await q.query(
          `update engines set price_mode = 'fixed', price_eur = $2, vat_included = $3, vat_rate = $4, stock_status = 'available',
             field_status = field_status || '{"price":"verified","vat":"verified"}'::jsonb, updated_at = now()
           where id = $1 and stock_status not in ('reserved','sold')`,
          [change.id, change.price, change.vatIncluded, change.rate],
        );
        await q.query("insert into audit_log (actor, action, entity, entity_id, data) values ($1, 'engine.price_import', 'engine', $2, $3)", [
          actor,
          change.id,
          JSON.stringify({ before, after: { priceMode: "fixed", priceEur: change.price, vatIncluded: change.vatIncluded, vatRate: change.rate, stock: "available" } }),
        ]);
      }
    }
    return {
      lines,
      changes: plan.length,
      refused: lines.filter((l) => l.outcome === "refused").length,
      empty: lines.filter((l) => l.outcome === "empty").length,
      applied: apply && plan.length > 0,
    };
  };
  // Applied as one piece: either every good row is written, or none.
  const result = apply ? await db.transaction((tx) => run(tx)) : await run(db);
  if (result.applied) invalidate("inventory");
  return result;
}
