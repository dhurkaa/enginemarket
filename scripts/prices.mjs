import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createDb } from "../db/runtime.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const apply = args.includes("--apply");
const templateAt = args.includes("--template") ? args[args.indexOf("--template") + 1] : null;
const file = args.find((a) => !a.startsWith("--") && a !== templateAt);

const COLUMNS = ["id", "engine", "listed_as", "photos", "page", "in_stock", "price_eur", "vat_included", "vat_rate_percent", "note"];
const LOT = new Set(["components", "short_block", "crankshaft", "cylinder_head", "block"]);

function splitLine(line, sep) {
  const out = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === sep) {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

export function parseSheet(text) {
  const lines = text
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .filter((l) => l.trim() !== "");
  if (!lines.length) return [];
  const head = lines[0];
  const sep = [";", "\t", ","].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const cols = splitLine(head, sep).map((c) => c.toLowerCase());
  return lines.slice(1).map((l, i) => {
    const f = splitLine(l, sep);
    const row = { line: i + 2 };
    cols.forEach((c, k) => (row[c] = f[k] ?? ""));
    return row;
  });
}

export function parseEuro(v) {
  let s = String(v ?? "")
    .replace(/[€\s ']/g, "")
    .replace(/eur$/i, "");
  if (!s) return null;
  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  if (lastDot >= 0 && lastComma >= 0) {
    const dec = lastDot > lastComma ? "." : ",";
    s = s.replace(dec === "." ? /,/g : /\./g, "").replace(",", ".");
  } else if (lastComma >= 0) {
    s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, "") : s.replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, "");
  }
  return /^\d+(\.\d{1,2})?$/.test(s) ? Number(s) : NaN;
}

const yesNo = (v) => {
  const s = String(v ?? "")
    .trim()
    .toLowerCase();
  if (["yes", "y", "ja", "po", "áno", "ano", "true", "1"].includes(s)) return true;
  if (["no", "n", "nein", "jo", "nie", "false", "0"].includes(s)) return false;
  return null;
};
const csvCell = (v) => (/[;",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

const db = await createDb({ pgliteDir: process.env.PGLITE_DIR ?? path.join(root, ".data", "pglite") });
try {
  if (templateAt) {
    const site = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
    const { rows } = await db.query(
      `select e.id, e.slug, e.manufacturer, e.engine_code, e.listing_kind, e.stock_status, e.price_mode, e.price_eur, e.vat_included,
              e.vat_rate, (select count(*)::int from engine_photos p where p.engine_id = e.id) as photos
         from engines e where e.publication = 'published' and not e.is_example order by e.id`,
    );
    const lines = [COLUMNS.join(";")];
    for (const r of rows) {
      const lot = LOT.has(r.listing_kind);
      const note = [
        lot ? "The photos show several parts: an order buys this listing as one item. Price the whole lot, or leave empty and sell by quote." : "",
        ["reserved", "sold"].includes(r.stock_status) ? `Currently ${r.stock_status}: not changed from this sheet.` : "",
      ]
        .filter(Boolean)
        .join(" ");
      lines.push(
        [
          r.id,
          `${r.manufacturer} ${r.engine_code}`,
          r.listing_kind.replace(/_/g, " "),
          r.photos,
          `${site}/engines/${r.slug}`,
          r.stock_status === "available" ? "yes" : "",
          r.price_mode === "fixed" && r.price_eur ? String(r.price_eur).replace(".", ",") : "",
          r.vat_included == null ? "" : r.vat_included ? "yes" : "no",
          r.vat_rate == null ? "" : String(Math.round(r.vat_rate * 10000) / 100).replace(".", ","),
          note,
        ]
          .map(csvCell)
          .join(";"),
      );
    }
    fs.writeFileSync(path.resolve(templateAt), "﻿" + lines.join("\r\n") + "\r\n");
    console.log(`[prices] wrote ${rows.length} listing(s) to ${path.resolve(templateAt)}`);
  } else {
    if (!file) throw new Error("Usage: npm run inventory:prices -- <sheet.csv> [--apply]   or   -- --template <sheet.csv>");
    const rows = parseSheet(fs.readFileSync(path.resolve(file), "utf8"));
    const plan = [];
    const report = [];
    for (const r of rows) {
      const id = String(r.id ?? "")
        .trim()
        .toLowerCase();
      if (!id) continue;
      const where = `line ${r.line} (${id})`;
      const price = parseEuro(r.price_eur);
      if (price == null) {
        report.push(`${where}: no price, stays "price on request"`);
        continue;
      }
      const e = (
        await db.query(
          "select id, engine_code, manufacturer, publication, is_example, listing_kind, stock_status, price_mode, price_eur, vat_included, vat_rate, field_status from engines where id = $1",
          [id],
        )
      ).rows[0];
      const problems = [];
      if (!e) problems.push("no such listing");
      else if (e.is_example || e.publication !== "published") problems.push(`listing is ${e.is_example ? "an example record" : e.publication}, not published`);
      if (Number.isNaN(price) || !(price > 0)) problems.push(`price "${r.price_eur}" is not a number above 0`);
      const inStock = yesNo(r.in_stock);
      if (inStock !== true) problems.push(inStock === false ? "marked not in stock" : `in_stock "${r.in_stock}" must be yes`);
      const vatIncluded = yesNo(r.vat_included);
      if (vatIncluded == null) problems.push(`vat_included "${r.vat_included}" must be yes or no`);
      const ratePct = parseEuro(r.vat_rate_percent);
      if (ratePct == null || Number.isNaN(ratePct) || ratePct < 0 || ratePct >= 100) problems.push(`vat_rate_percent "${r.vat_rate_percent}" must be a percentage such as 23`);
      if (e && ["reserved", "sold"].includes(e.stock_status)) problems.push(`unit is ${e.stock_status} (held by an order or sold): change it in the admin`);
      if (problems.length) {
        report.push(`${where}: NOT CHANGED — ${problems.join("; ")}`);
        continue;
      }
      const rate = Math.round(ratePct * 100) / 10000;
      plan.push({ e, price, vatIncluded, rate });
      const was = e.price_mode === "fixed" && e.price_eur ? `€${e.price_eur}` : "on request";
      report.push(
        `${where} ${e.manufacturer} ${e.engine_code}: price ${was} → €${price.toFixed(2)} (${vatIncluded ? "incl." : "plus"} ${ratePct} % VAT), in stock` +
          (LOT.has(e.listing_kind) ? `  [note: a lot of several parts (${e.listing_kind}) — one order buys all of it]` : ""),
      );
    }
    for (const l of report) console.log(`[prices] ${l}`);
    if (!apply) {
      console.log(`[prices] dry run: ${plan.length} listing(s) would change. Add --apply to write.`);
    } else if (plan.length) {
      const actor = `sheet:${path.basename(file)}`;
      await db.transaction(async (tx) => {
        for (const { e, price, vatIncluded, rate } of plan) {
          await tx.query(
            `update engines set price_mode = 'fixed', price_eur = $2, vat_included = $3, vat_rate = $4, stock_status = 'available',
               field_status = field_status || '{"price":"verified","vat":"verified"}'::jsonb, updated_at = now()
             where id = $1 and stock_status not in ('reserved','sold')`,
            [e.id, price, vatIncluded, rate],
          );
          await tx.query("insert into audit_log (actor, action, entity, entity_id, data) values ($1, 'engine.price_import', 'engine', $2, $3)", [
            actor,
            e.id,
            JSON.stringify({
              before: { priceMode: e.price_mode, priceEur: e.price_eur, vatIncluded: e.vat_included, vatRate: e.vat_rate, stock: e.stock_status },
              after: { priceMode: "fixed", priceEur: price, vatIncluded, vatRate: rate, stock: "available" },
            }),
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
