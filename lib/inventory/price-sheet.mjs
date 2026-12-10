// The price sheet: one row per listing, read and written the same way by the command line
// (scripts/prices.mjs) and by the admin (Inventory → Import). Pure: no database, no files.
//
// A sheet can only do one thing to a listing: give a published, real listing a verified price with its VAT
// and mark it in stock. Every other row is left alone and the reason is said. Nothing is guessed: a price
// that does not parse, a missing VAT answer or a unit held by an order means "not changed".

export const COLUMNS = ["id", "engine", "listed_as", "photos", "page", "in_stock", "price_eur", "vat_included", "vat_rate_percent", "note"];
/** Listings whose photographs show several parts: an order buys the whole lot. */
export const LOT = new Set(["components", "short_block", "crankshaft", "cylinder_head", "block"]);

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

/** Rows of a sheet as objects keyed by the header's column names; `line` is the line in the file. */
export function parseSheet(text) {
  const lines = String(text ?? "")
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

/** A euro amount as people type it ("1 234,50", "€ 1,234.50", "4920"): a number, null when empty, NaN when unreadable. */
export function parseEuro(v) {
  let s = String(v ?? "")
    .replace(/[€\s  ']/g, "")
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

export function yesNo(v) {
  const s = String(v ?? "")
    .trim()
    .toLowerCase();
  if (["yes", "y", "ja", "po", "áno", "ano", "true", "1"].includes(s)) return true;
  if (["no", "n", "nein", "jo", "nie", "false", "0"].includes(s)) return false;
  return null;
}

/**
 * One cell of a CSV file. Text that a spreadsheet program would run as a formula (it starts with =, +, - or @)
 * gets an apostrophe in front, which such programs show as plain text; a plain negative number is left alone.
 */
export const csvCell = (v) => {
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s)) s = `'${s}`;
  return /[;",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** A text file a spreadsheet program opens correctly: semicolons, a byte order mark, Windows line ends. */
export function toCsv(rows) {
  return "﻿" + rows.map((r) => r.map(csvCell).join(";")).join("\r\n") + "\r\n";
}

/**
 * One listing as a row of the sheet. `r` is the engine's database row with a `photos` count.
 * @param {{id: string, slug: string, manufacturer: string, engine_code: string, listing_kind: string, stock_status: string, price_mode: string, price_eur: number|string|null, vat_included: boolean|null, vat_rate: number|string|null, photos: number}} r
 */
export function sheetRow(r, siteUrl) {
  const lot = LOT.has(r.listing_kind);
  const note = [
    lot ? "The photos show several parts: an order buys this listing as one item. Price the whole lot, or leave empty and sell by quote." : "",
    ["reserved", "sold"].includes(r.stock_status) ? `Currently ${r.stock_status}: not changed from this sheet.` : "",
  ]
    .filter(Boolean)
    .join(" ");
  return [
    r.id,
    `${r.manufacturer} ${r.engine_code}`,
    r.listing_kind.replace(/_/g, " "),
    r.photos,
    `${siteUrl}/engines/${r.slug}`,
    r.stock_status === "available" ? "yes" : "",
    r.price_mode === "fixed" && r.price_eur ? String(r.price_eur).replace(".", ",") : "",
    r.vat_included == null ? "" : r.vat_included ? "yes" : "no",
    r.vat_rate == null ? "" : String(Math.round(Number(r.vat_rate) * 10000) / 100).replace(".", ","),
    note,
  ];
}

/**
 * What one row of a sheet would do to its listing.
 * `e` is the listing's database row, or null when there is none with that id.
 * Returns `skip` for a row without an id, otherwise a line for the report and, when the row is good, the change.
 */
export function planRow(r, e) {
  const id = String(r.id ?? "")
    .trim()
    .toLowerCase();
  if (!id) return { skip: true };
  const where = `line ${r.line} (${id})`;
  const price = parseEuro(r.price_eur);
  if (price == null) return { id, ok: false, empty: true, line: `${where}: no price, stays "price on request"` };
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
  if (problems.length) return { id, ok: false, empty: false, line: `${where}: NOT CHANGED — ${problems.join("; ")}` };
  const rate = Math.round(ratePct * 100) / 10000;
  const was = e.price_mode === "fixed" && e.price_eur ? `€${e.price_eur}` : "on request";
  return {
    id,
    ok: true,
    empty: false,
    change: { id: e.id, price, vatIncluded, rate },
    before: { priceMode: e.price_mode, priceEur: e.price_eur, vatIncluded: e.vat_included, vatRate: e.vat_rate, stock: e.stock_status },
    line:
      `${where} ${e.manufacturer} ${e.engine_code}: price ${was} → €${price.toFixed(2)} (${vatIncluded ? "incl." : "plus"} ${ratePct} % VAT), in stock` +
      (LOT.has(e.listing_kind) ? `  [note: a lot of several parts (${e.listing_kind}) — one order buys all of it]` : ""),
  };
}
