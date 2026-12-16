// Pure pricing arithmetic and supplier-sheet reading: no database, no files, shared by the admin actions
// and the unit tests. All amounts are whole cents. Nothing here invents an amount: every result is either
// derived from figures an administrator gave, or a named refusal.

import { parseEuro, parseSheet } from "./price-sheet.mjs";

/** What a bulk change can do to the ticked listings' starting prices. */
export const BULK_OPS = ["increase_pct", "decrease_pct", "increase_eur", "decrease_eur", "set", "copy_cost"];

export const BULK_OP_LABEL = {
  increase_pct: "Increase by a percentage",
  decrease_pct: "Decrease by a percentage",
  increase_eur: "Increase by a euro amount",
  decrease_eur: "Decrease by a euro amount",
  set: "Set an exact starting price (€)",
  copy_cost: "Copy the supplier cost, plus a markup (%)",
};

/**
 * One listing's proposed new starting price under a bulk operation, or the reason there is none.
 * `row` carries what the listing has now: { startingCents, costCents }.
 * Returns { cents } or { problem }. A result is always a whole number of cents above zero.
 */
export function applyBulk(op, value, row) {
  const v = Number(value);
  if (!Number.isFinite(v)) return { problem: "the value is not a number" };
  const from = row.startingCents;
  const price = (cents, what) => {
    const r = Math.round(cents);
    if (!Number.isSafeInteger(r) || r <= 0) return { problem: `${what} would be €${(cents / 100).toFixed(2)}, which is not a price above zero` };
    return { cents: r };
  };
  switch (op) {
    case "increase_pct":
    case "decrease_pct": {
      if (!(v >= 0) || v > 1000) return { problem: "the percentage must be between 0 and 1000" };
      if (from == null) return { problem: "no starting price to change" };
      const f = op === "increase_pct" ? 1 + v / 100 : 1 - v / 100;
      return price(from * f, "the new price");
    }
    case "increase_eur":
    case "decrease_eur": {
      const cents = Math.round(v * 100);
      if (!(cents >= 0)) return { problem: "the amount must be zero or more" };
      if (from == null) return { problem: "no starting price to change" };
      return price(op === "increase_eur" ? from + cents : from - cents, "the new price");
    }
    case "set": {
      return price(v * 100, "the price");
    }
    case "copy_cost": {
      if (!(v >= 0) || v > 1000) return { problem: "the markup must be between 0 and 1000 percent" };
      if (row.costCents == null) return { problem: "no supplier cost recorded for this listing" };
      return price(row.costCents * (1 + v / 100), "cost plus markup");
    }
    default:
      return { problem: "unknown operation" };
  }
}

/** "B58B30A" from however the sheet wrote it, for matching. Mirrors db/codes.mjs normaliseCode. */
export const normCode = (s) =>
  String(s ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");

export const OFFER_CONFIGS = ["bare", "complete", "short_block", "long_block", "unspecified"];
export const OFFER_CONDITIONS = ["new", "used", "remanufactured", "unknown"];

const word = (v, allowed, fallback) => {
  const s = String(v ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  if (!s) return fallback;
  if (allowed.includes(s)) return s;
  if (s === "refurbished" || s === "reman" || s === "remanufactured") return "remanufactured";
  if (s === "long_block" || s === "longblock") return "long_block";
  if (s === "short_block" || s === "shortblock") return "short_block";
  return null;
};

/**
 * Reads a supplier price list (CSV: engine_code or id, configuration, condition, cost_eur, and optionally
 * availability, part_number, notes) against the known listings, and says what each row would become.
 * `engines`: [{ id, code, aliases, manufacturer, listingKind, publication, isExample }]. Pure planning —
 * creating offers, and every judgement about publishing, stays with the administrator.
 */
export function planSupplierSheet(text, engines) {
  const rows = parseSheet(text);
  const byId = new Map(engines.map((e) => [e.id.toLowerCase(), e]));
  const byCode = new Map();
  for (const e of engines) {
    for (const c of [e.code, ...(e.aliases ?? [])]) {
      const n = normCode(c);
      if (!n) continue;
      if (!byCode.has(n)) byCode.set(n, []);
      byCode.get(n).push(e);
    }
  }
  const out = [];
  const seen = new Map();
  for (const r of rows) {
    const where = `line ${r.line}`;
    const costRaw = r.cost_eur ?? r.price_eur ?? r.cost ?? "";
    const cost = parseEuro(costRaw);
    const configuration = word(r.configuration ?? r.config, OFFER_CONFIGS, "unspecified");
    const condition = word(r.condition, OFFER_CONDITIONS, "unknown");
    const code = r.engine_code ?? r.engine ?? r.code ?? "";
    // An id can come in its own column or stand in the code column: "em-0002" is unmistakably an id.
    const idGiven =
      String(r.id ?? "")
        .trim()
        .toLowerCase() || (/^em-\d{4,9}$/i.test(String(code).trim()) ? String(code).trim().toLowerCase() : "");
    const problems = [];
    if (cost == null) problems.push("no cost");
    else if (Number.isNaN(cost) || !(cost > 0)) problems.push(`cost "${costRaw}" is not an amount above zero`);
    if (configuration == null) problems.push(`configuration "${r.configuration ?? r.config}" is not one of: ${OFFER_CONFIGS.join(", ")}`);
    if (condition == null) problems.push(`condition "${r.condition}" is not one of: ${OFFER_CONDITIONS.join(", ")}`);

    let matches = [];
    if (idGiven) matches = byId.has(idGiven) ? [byId.get(idGiven)] : [];
    else if (normCode(code)) matches = byCode.get(normCode(code)) ?? [];
    if (!idGiven && !normCode(code)) problems.push("no engine code or id");
    else if (!matches.length) problems.push(idGiven ? `no listing with id "${idGiven}"` : `no listing with code "${code}"`);

    if (problems.length) {
      out.push({ line: r.line, outcome: "refused", text: `${where}: NOT READ — ${problems.join("; ")}` });
      continue;
    }

    // One offer per listing, configuration and condition per sheet; several listings share a code, so a
    // code that matches more than one is kept but flagged for the administrator to settle.
    const ambiguous = matches.length > 1;
    for (const e of matches) {
      const key = `${e.id}|${configuration}|${condition}`;
      if (seen.has(key)) {
        out.push({ line: r.line, outcome: "refused", text: `${where} (${e.id}): NOT READ — same listing, configuration and condition as line ${seen.get(key)}` });
        continue;
      }
      seen.set(key, r.line);
      out.push({
        line: r.line,
        outcome: "offer",
        engineId: e.id,
        label: `${e.manufacturer} ${e.code}`,
        configuration,
        condition,
        costCents: Math.round(cost * 100),
        availability: String(r.availability ?? "").trim() || null,
        notes: String(r.notes ?? r.note ?? "").trim() || null,
        sourceRef: `line ${r.line}`,
        ambiguous,
        reviewNote: ambiguous ? `code "${code}" matches ${matches.length} listings; confirm this is the right one` : null,
        text:
          `${where} ${e.manufacturer} ${e.code} (${e.id}): ${configuration === "unspecified" ? "" : configuration + ", "}${condition}, cost €${cost.toFixed(2)}` +
          (ambiguous ? `  [check: code matches ${matches.length} listings]` : ""),
      });
    }
  }
  return out;
}
