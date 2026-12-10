// Price sheets from the command line. The same sheet can be exported and imported in the admin
// (Inventory → Export / Import); both use the rules in lib/inventory/price-sheet.mjs.
//
//   npm run inventory:prices -- --template sheet.csv     write a sheet with one row per published listing
//   npm run inventory:prices -- sheet.csv                say what the sheet would change (dry run)
//   npm run inventory:prices -- sheet.csv --apply        write the changes
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createDb } from "../db/runtime.mjs";
import { COLUMNS, parseSheet, planRow, sheetRow, toCsv } from "../lib/inventory/price-sheet.mjs";

export { parseEuro, parseSheet } from "../lib/inventory/price-sheet.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const apply = args.includes("--apply");
const templateAt = args.includes("--template") ? args[args.indexOf("--template") + 1] : null;
const file = args.find((a) => !a.startsWith("--") && a !== templateAt);

const db = await createDb({ pgliteDir: process.env.PGLITE_DIR ?? path.join(root, ".data", "pglite") });
try {
  if (templateAt) {
    const site = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
    const { rows } = await db.query(
      `select e.id, e.slug, e.manufacturer, e.engine_code, e.listing_kind, e.stock_status, e.price_mode, e.price_eur, e.vat_included,
              e.vat_rate, (select count(*)::int from engine_photos p where p.engine_id = e.id) as photos
         from engines e where e.publication = 'published' and not e.is_example order by e.id`,
    );
    fs.writeFileSync(path.resolve(templateAt), toCsv([COLUMNS, ...rows.map((r) => sheetRow(r, site))]));
    console.log(`[prices] wrote ${rows.length} listing(s) to ${path.resolve(templateAt)}`);
  } else {
    if (!file) throw new Error("Usage: npm run inventory:prices -- <sheet.csv> [--apply]   or   -- --template <sheet.csv>");
    const rows = parseSheet(fs.readFileSync(path.resolve(file), "utf8"));
    const plan = [];
    for (const r of rows) {
      const id = String(r.id ?? "")
        .trim()
        .toLowerCase();
      const e = id
        ? ((
            await db.query(
              "select id, engine_code, manufacturer, publication, is_example, listing_kind, stock_status, price_mode, price_eur, vat_included, vat_rate from engines where id = $1",
              [id],
            )
          ).rows[0] ?? null)
        : null;
      const p = planRow(r, e);
      if (p.skip) continue;
      console.log(`[prices] ${p.line}`);
      if (p.ok) plan.push(p);
    }
    if (!apply) {
      console.log(`[prices] dry run: ${plan.length} listing(s) would change. Add --apply to write.`);
    } else if (plan.length) {
      const actor = `sheet:${path.basename(file)}`;
      await db.transaction(async (tx) => {
        for (const { change, before } of plan) {
          await tx.query(
            `update engines set price_mode = 'fixed', price_eur = $2, vat_included = $3, vat_rate = $4, stock_status = 'available',
               field_status = field_status || '{"price":"verified","vat":"verified"}'::jsonb, updated_at = now()
             where id = $1 and stock_status not in ('reserved','sold')`,
            [change.id, change.price, change.vatIncluded, change.rate],
          );
          await tx.query("insert into audit_log (actor, action, entity, entity_id, data) values ($1, 'engine.price_import', 'engine', $2, $3)", [
            actor,
            change.id,
            JSON.stringify({ before, after: { priceMode: "fixed", priceEur: change.price, vatIncluded: change.vatIncluded, vatRate: change.rate, stock: "available" } }),
          ]);
        }
      });
      console.log(`[prices] applied: ${plan.length} listing(s) now have a verified price and are in stock.`);
    } else {
      console.log("[prices] nothing to apply.");
    }
  }
} catch (err) {
  console.error(`[prices] ${err.message}`);
  process.exitCode = 1;
} finally {
  await db.close();
}
