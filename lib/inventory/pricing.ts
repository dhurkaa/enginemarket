import "server-only";
import { invalidate } from "@/lib/cache";
import { audit, getDb, type Queryable } from "@/lib/db";
import { applyBulk, planSupplierSheet, type BulkOp, type PlannedOfferRow } from "./pricing-rules.mjs";
import type { Condition, ListingKind, OfferConfiguration, OfferStatus, Supplier, SupplierOffer } from "./types";

/**
 * Pricing stewardship: the public starting price every visitor sees, the private supplier costs behind it,
 * and the audit trail between them. Three amounts, three rules (db/migrations/0012_pricing.sql):
 *
 *   - a supplier's cost is private and is never copied anywhere without an administrator's say-so;
 *   - the starting price is advertised the moment an administrator sets it, and only then;
 *   - the exact verified price (lib/inventory/rules.ts) is still the only amount checkout will charge.
 *
 * Every change here lands in audit_log with the amount before and after, who did it, and where the figure
 * came from. Accepted orders, quotes and invoices are never rewritten: they carry their own amounts.
 */

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v == null ? null : String(v));

// --- Suppliers --------------------------------------------------------------------------------------------

export async function listSuppliers(includeInactive = true): Promise<Supplier[]> {
  const db = await getDb();
  const { rows } = await db.query<{ id: number; name: string; contact: string | null; notes: string | null; active: boolean }>(
    `select id, name, contact, notes, active from suppliers ${includeInactive ? "" : "where active"} order by active desc, name`,
  );
  return rows.map((r) => ({ ...r, id: Number(r.id) }));
}

export async function saveSupplier(input: { id?: number; name: string; contact: string; notes: string; active: boolean }, actor: string): Promise<{ error?: string }> {
  const name = input.name.trim().slice(0, 200);
  if (!name) return { error: "A supplier needs a name." };
  const db = await getDb();
  try {
    if (input.id) {
      await db.query("update suppliers set name=$2, contact=$3, notes=$4, active=$5, updated_at=now() where id=$1", [
        input.id,
        name,
        input.contact.trim().slice(0, 300) || null,
        input.notes.trim().slice(0, 2000) || null,
        input.active,
      ]);
      await audit(actor, "supplier.update", "supplier", String(input.id), { name });
    } else {
      const { rows } = await db.query<{ id: number }>("insert into suppliers (name, contact, notes, active) values ($1,$2,$3,$4) returning id", [
        name,
        input.contact.trim().slice(0, 300) || null,
        input.notes.trim().slice(0, 2000) || null,
        input.active,
      ]);
      await audit(actor, "supplier.create", "supplier", String(rows[0].id), { name });
    }
  } catch (err) {
    if (String(err).includes("suppliers_name_key")) return { error: `A supplier named "${name}" already exists.` };
    throw err;
  }
  return {};
}

// --- Offers -----------------------------------------------------------------------------------------------

type OfferRow = {
  id: number;
  engine_id: string;
  supplier_id: number;
  supplier_name: string;
  configuration: OfferConfiguration;
  condition: Condition;
  cost_cents: number | null;
  availability: string | null;
  status: OfferStatus;
  ambiguous: boolean;
  review_note: string | null;
  source: string | null;
  source_ref: string | null;
  notes: string | null;
  created_at: unknown;
  updated_at: unknown;
  updated_by: string | null;
};

const toOffer = (r: OfferRow): SupplierOffer => ({
  id: Number(r.id),
  engineId: r.engine_id,
  supplierId: Number(r.supplier_id),
  supplierName: r.supplier_name,
  configuration: r.configuration,
  condition: r.condition,
  costCents: r.cost_cents == null ? null : Number(r.cost_cents),
  availability: r.availability,
  status: r.status,
  ambiguous: Boolean(r.ambiguous),
  reviewNote: r.review_note,
  source: r.source,
  sourceRef: r.source_ref,
  notes: r.notes,
  createdAt: iso(r.created_at)!,
  updatedAt: iso(r.updated_at)!,
  updatedBy: r.updated_by,
});

const OFFER_SELECT = `select o.*, s.name as supplier_name from supplier_offers o join suppliers s on s.id = o.supplier_id`;

export interface OfferFilter {
  status?: OfferStatus;
  supplierId?: number;
  engineId?: string;
  ambiguous?: boolean;
}

export async function listOffers(f: OfferFilter = {}, limit = 500): Promise<SupplierOffer[]> {
  const db = await getDb();
  const where: string[] = ["true"];
  const params: unknown[] = [];
  if (f.status) {
    params.push(f.status);
    where.push(`o.status = $${params.length}`);
  }
  if (f.supplierId) {
    params.push(f.supplierId);
    where.push(`o.supplier_id = $${params.length}`);
  }
  if (f.engineId) {
    params.push(f.engineId);
    where.push(`o.engine_id = $${params.length}`);
  }
  if (f.ambiguous) where.push("o.ambiguous");
  params.push(limit);
  const { rows } = await db.query<OfferRow>(
    `${OFFER_SELECT} where ${where.join(" and ")} order by o.status = 'pending_review' desc, o.updated_at desc, o.id limit $${params.length}`,
    params,
  );
  return rows.map(toOffer);
}

export async function offersByEngine(engineId: string): Promise<SupplierOffer[]> {
  return listOffers({ engineId }, 100);
}

/** Approve or reject offers. Approving never touches the public starting price: adopting is its own act. */
export async function setOfferStatus(ids: number[], status: Extract<OfferStatus, "approved" | "rejected">, actor: string, note?: string): Promise<number> {
  if (!ids.length) return 0;
  const db = await getDb();
  const { rows } = await db.query<{ id: number; engine_id: string; status: string }>(
    `update supplier_offers set status = $2, review_note = coalesce(nullif($3, ''), review_note), ambiguous = false, updated_at = now(), updated_by = $4
      where id = any($1::int[]) and status in ('pending_review','approved','rejected') returning id, engine_id, status`,
    [ids, status, note?.slice(0, 500) ?? "", actor],
  );
  for (const r of rows) await audit(actor, "offer.status", "engine", r.engine_id, { offerId: Number(r.id), status, note: note || undefined });
  return rows.length;
}

// --- The starting price and the private figures beside it --------------------------------------------------

export interface StewardshipPatch {
  startingPriceCents?: number | null;
  supplierCostCents?: number | null;
  preferredSupplierId?: number | null;
  notes?: string | null;
}

const asPrice = (v: number | null | undefined): number | null => {
  if (v == null) return null;
  if (!Number.isSafeInteger(v) || v <= 0) throw new PricingError("A price is a whole number of cents above zero.");
  return v;
};

export class PricingError extends Error {}

/**
 * Change one listing's pricing stewardship. Only the fields present in the patch change. Every call is one
 * audit entry carrying before and after. `source` says where the figure came from ('manual', 'editor',
 * 'bulk', 'import', 'offer:<id>').
 */
export async function updateStewardship(engineId: string, patch: StewardshipPatch, actor: string, source: string): Promise<{ error?: string }> {
  const db = await getDb();
  const result = await db.transaction(async (tx) => {
    const { rows } = await tx.query<Record<string, unknown>>(
      "select starting_price_cents, supplier_cost_cents, preferred_supplier_id, pricing_notes, publication from engines where id = $1 for update",
      [engineId],
    );
    if (!rows.length) return { error: `No listing ${engineId}.` };
    const prev = rows[0];
    const sets: string[] = [];
    const params: unknown[] = [engineId];
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const put = (col: string, value: unknown, was: unknown, name: string) => {
      params.push(value);
      sets.push(`${col} = $${params.length}`);
      before[name] = was ?? null;
      after[name] = value ?? null;
    };
    if ("startingPriceCents" in patch) {
      const v = asPrice(patch.startingPriceCents);
      put("starting_price_cents", v, prev.starting_price_cents == null ? null : Number(prev.starting_price_cents), "startingPriceCents");
      params.push(source, actor);
      sets.push(`starting_price_source = $${params.length - 1}`, `starting_price_updated_at = now()`, `starting_price_updated_by = $${params.length}`);
    }
    if ("supplierCostCents" in patch)
      put("supplier_cost_cents", asPrice(patch.supplierCostCents), prev.supplier_cost_cents == null ? null : Number(prev.supplier_cost_cents), "supplierCostCents");
    if ("preferredSupplierId" in patch)
      put("preferred_supplier_id", patch.preferredSupplierId ?? null, prev.preferred_supplier_id == null ? null : Number(prev.preferred_supplier_id), "preferredSupplierId");
    if ("notes" in patch) put("pricing_notes", patch.notes?.trim().slice(0, 2000) || null, prev.pricing_notes ?? null, "notes");
    if (!sets.length) return {};
    await tx.query(`update engines set ${sets.join(", ")}, updated_at = now() where id = $1`, params);
    await tx.query("insert into audit_log (actor, action, entity, entity_id, data) values ($1, 'engine.price_change', 'engine', $2, $3)", [
      actor,
      engineId,
      JSON.stringify({ before, after, source }),
    ]);
    return {};
  });
  if (!result.error) invalidate("inventory");
  return result;
}

/** Adopt supplier offers as public starting prices, amount unchanged: no invented margin (the bulk tools add one when the administrator asks). */
export async function adoptOffers(ids: number[], actor: string, overwrite: boolean): Promise<{ adopted: number; skipped: string[] }> {
  if (!ids.length) return { adopted: 0, skipped: [] };
  const db = await getDb();
  const skipped: string[] = [];
  let adopted = 0;
  await db.transaction(async (tx) => {
    const { rows } = await tx.query<OfferRow & { starting_price_cents: number | null }>(
      `select o.*, s.name as supplier_name, e.starting_price_cents from supplier_offers o
         join suppliers s on s.id = o.supplier_id join engines e on e.id = o.engine_id
        where o.id = any($1::int[]) order by o.id for update of o, e`,
      [ids],
    );
    for (const r of rows) {
      const label = `${r.engine_id} (offer ${r.id}, ${r.supplier_name})`;
      if (r.cost_cents == null) {
        skipped.push(`${label}: the offer has no amount`);
        continue;
      }
      if (r.ambiguous) {
        skipped.push(`${label}: flagged as ambiguous; confirm the match first`);
        continue;
      }
      if (r.status === "rejected" || r.status === "superseded") {
        skipped.push(`${label}: the offer is ${r.status}`);
        continue;
      }
      if (r.starting_price_cents != null && !overwrite) {
        skipped.push(`${label}: the listing already has a starting price; tick "replace existing" to change it`);
        continue;
      }
      await tx.query(
        `update engines set starting_price_cents = $2, starting_price_source = $3, starting_price_updated_at = now(), starting_price_updated_by = $4,
           supplier_cost_cents = $2, preferred_supplier_id = $5, updated_at = now() where id = $1`,
        [r.engine_id, Number(r.cost_cents), `offer:${r.id}`, actor, Number(r.supplier_id)],
      );
      await tx.query("update supplier_offers set status = 'approved', updated_at = now(), updated_by = $2 where id = $1", [r.id, actor]);
      await tx.query("insert into audit_log (actor, action, entity, entity_id, data) values ($1, 'engine.price_change', 'engine', $2, $3)", [
        actor,
        r.engine_id,
        JSON.stringify({
          before: { startingPriceCents: r.starting_price_cents == null ? null : Number(r.starting_price_cents) },
          after: { startingPriceCents: Number(r.cost_cents), supplierCostCents: Number(r.cost_cents), preferredSupplierId: Number(r.supplier_id) },
          source: `offer:${r.id}`,
        }),
      ]);
      adopted++;
    }
  });
  if (adopted) invalidate("inventory");
  return { adopted, skipped };
}

// --- The pricing table ---------------------------------------------------------------------------------------

export interface PricingRow {
  id: string;
  code: string;
  manufacturer: string;
  listingKind: ListingKind;
  condition: Condition;
  publication: string;
  stockStatus: string;
  isExample: boolean;
  fixedPriceEur: number | null;
  fixedVerified: boolean;
  startingPriceCents: number | null;
  startingUpdatedAt: string | null;
  startingUpdatedBy: string | null;
  supplierCostCents: number | null;
  preferredSupplierId: number | null;
  preferredSupplierName: string | null;
  bestOfferCents: number | null;
  offersPending: number;
  notes: string | null;
}

export const PRICING_SORTS = {
  code: "e.engine_code",
  starting: "e.starting_price_cents",
  cost: "coalesce(e.supplier_cost_cents, best_offer.cents)",
  updated: "coalesce(e.starting_price_updated_at, e.updated_at)",
} as const;
export type PricingSort = keyof typeof PRICING_SORTS;

export interface PricingFilter {
  q?: string;
  make?: string;
  kind?: string;
  condition?: string;
  supplierId?: number;
  /** Published listings whose visitors still see "price on request": no starting and no verified fixed price. */
  missing?: boolean;
  sort?: PricingSort;
  dir?: "asc" | "desc";
}

const MISSING_WHERE = `e.publication = 'published' and not e.is_example and e.starting_price_cents is null
  and not (e.price_mode = 'fixed' and e.price_eur is not null and e.field_status->>'price' = 'verified')`;

export async function pricingPage(f: PricingFilter = {}, pageWanted = 1, pageSize = 50): Promise<{ items: PricingRow[]; total: number; page: number; pages: number }> {
  const db = await getDb();
  const where: string[] = ["not e.is_demo"];
  const params: unknown[] = [];
  if (f.q) {
    params.push(`%${f.q.toUpperCase().replace(/[^A-Z0-9]/g, "")}%`, `%${f.q.toLowerCase()}%`);
    where.push(
      `(e.search_codes like lower($${params.length - 1}) or upper(e.sku) like $${params.length - 1} or lower(e.manufacturer) like $${params.length} or e.id like $${params.length})`,
    );
  }
  if (f.make) {
    params.push(f.make);
    where.push(`e.manufacturer = $${params.length}`);
  }
  if (f.kind) {
    params.push(f.kind);
    where.push(`e.listing_kind = $${params.length}`);
  }
  if (f.condition) {
    params.push(f.condition);
    where.push(`e.condition = $${params.length}`);
  }
  if (f.supplierId) {
    params.push(f.supplierId);
    where.push(`(e.preferred_supplier_id = $${params.length} or exists (select 1 from supplier_offers so where so.engine_id = e.id and so.supplier_id = $${params.length}))`);
  }
  if (f.missing) where.push(`(${MISSING_WHERE})`);
  const w = where.join(" and ");
  const total = (await db.query<{ n: number }>(`select count(*)::int as n from engines e where ${w}`, [...params])).rows[0].n;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, Math.floor(pageWanted) || 1), pages);
  const col = PRICING_SORTS[f.sort ?? "code"] ?? PRICING_SORTS.code;
  const dir = f.dir === "desc" ? "desc" : "asc";
  params.push(pageSize, (page - 1) * pageSize);
  const { rows } = await db.query<Record<string, unknown>>(
    `select e.id, e.engine_code, e.manufacturer, e.listing_kind, e.condition, e.publication, e.stock_status, e.is_example,
            e.price_eur, (e.price_mode = 'fixed' and e.price_eur is not null and e.field_status->>'price' = 'verified') as fixed_verified,
            e.starting_price_cents, e.starting_price_updated_at, e.starting_price_updated_by,
            e.supplier_cost_cents, e.preferred_supplier_id, s.name as preferred_supplier_name, e.pricing_notes,
            best_offer.cents as best_offer_cents,
            coalesce(pending.n, 0) as offers_pending
       from engines e
       left join suppliers s on s.id = e.preferred_supplier_id
       left join lateral (select min(cost_cents)::int as cents from supplier_offers so where so.engine_id = e.id and so.status in ('pending_review','approved')) best_offer on true
       left join lateral (select count(*)::int as n from supplier_offers so where so.engine_id = e.id and so.status = 'pending_review') pending on true
      where ${w} order by ${col} ${dir} nulls last, e.id limit $${params.length - 1} offset $${params.length}`,
    params,
  );
  return {
    items: rows.map((r) => ({
      id: String(r.id),
      code: String(r.engine_code),
      manufacturer: String(r.manufacturer),
      listingKind: r.listing_kind as ListingKind,
      condition: r.condition as Condition,
      publication: String(r.publication),
      stockStatus: String(r.stock_status),
      isExample: Boolean(r.is_example),
      fixedPriceEur: r.price_eur == null ? null : Number(r.price_eur),
      fixedVerified: Boolean(r.fixed_verified),
      startingPriceCents: r.starting_price_cents == null ? null : Number(r.starting_price_cents),
      startingUpdatedAt: iso(r.starting_price_updated_at),
      startingUpdatedBy: (r.starting_price_updated_by as string) ?? null,
      supplierCostCents: r.supplier_cost_cents == null ? null : Number(r.supplier_cost_cents),
      preferredSupplierId: r.preferred_supplier_id == null ? null : Number(r.preferred_supplier_id),
      preferredSupplierName: (r.preferred_supplier_name as string) ?? null,
      bestOfferCents: r.best_offer_cents == null ? null : Number(r.best_offer_cents),
      offersPending: Number(r.offers_pending),
      notes: (r.pricing_notes as string) ?? null,
    })),
    total,
    page,
    pages,
  };
}

/** Published listings whose visitors still see "price on request". Shown on the dashboard until it is zero. */
export async function missingPriceCount(): Promise<number> {
  const db = await getDb();
  return (await db.query<{ n: number }>(`select count(*)::int as n from engines e where not e.is_demo and ${MISSING_WHERE}`)).rows[0].n;
}

/** Supplier offers still awaiting the administrator's review. */
export async function pendingOfferCount(): Promise<number> {
  const db = await getDb();
  return (await db.query<{ n: number }>("select count(*)::int as n from supplier_offers where status = 'pending_review'")).rows[0].n;
}

// --- Bulk changes ---------------------------------------------------------------------------------------------

export interface BulkPreviewRow {
  id: string;
  label: string;
  oldCents: number | null;
  newCents: number | null;
  problem: string | null;
}

/**
 * What a bulk operation would do (apply = false), or that same plan written (apply = true). The apply step
 * reads every listing again under lock, so a price that changed between preview and confirmation is
 * recomputed from its current amount, never from the stale preview.
 */
export async function bulkAdjust(ids: string[], op: BulkOp, value: number, actor: string, apply: boolean): Promise<{ rows: BulkPreviewRow[]; changed: number }> {
  const clean = [...new Set(ids.filter((id) => /^em-\d{4,9}$/.test(id)))].slice(0, 500);
  if (!clean.length) return { rows: [], changed: 0 };
  const db = await getDb();
  const run = async (q: Queryable): Promise<{ rows: BulkPreviewRow[]; changed: number }> => {
    const { rows } = await q.query<Record<string, unknown>>(
      `select id, manufacturer, engine_code, starting_price_cents, supplier_cost_cents from engines where id = any($1::text[]) and not is_demo order by id${apply ? " for update" : ""}`,
      [clean],
    );
    const out: BulkPreviewRow[] = [];
    let changed = 0;
    for (const r of rows) {
      const oldCents = r.starting_price_cents == null ? null : Number(r.starting_price_cents);
      const res = applyBulk(op, value, { startingCents: oldCents, costCents: r.supplier_cost_cents == null ? null : Number(r.supplier_cost_cents) });
      const row: BulkPreviewRow = {
        id: String(r.id),
        label: `${r.manufacturer} ${r.engine_code}`,
        oldCents,
        newCents: res.cents ?? null,
        problem: res.problem ?? null,
      };
      out.push(row);
      if (row.problem || row.newCents == null || row.newCents === oldCents) continue;
      if (apply) {
        await q.query(
          `update engines set starting_price_cents = $2, starting_price_source = 'bulk', starting_price_updated_at = now(), starting_price_updated_by = $3, updated_at = now() where id = $1`,
          [row.id, row.newCents, actor],
        );
        await q.query("insert into audit_log (actor, action, entity, entity_id, data) values ($1, 'engine.price_bulk', 'engine', $2, $3)", [
          actor,
          row.id,
          JSON.stringify({ before: { startingPriceCents: oldCents }, after: { startingPriceCents: row.newCents }, source: "bulk", op, value }),
        ]);
      }
      changed++;
    }
    return { rows: out, changed };
  };
  const result = apply ? await db.transaction(run) : await run(db);
  if (apply && result.changed) invalidate("inventory");
  return result;
}

// --- Supplier price list import ---------------------------------------------------------------------------------

export const MAX_OFFER_SHEET_BYTES = 512 * 1024;

export interface OfferImportResult {
  lines: { outcome: string; text: string }[];
  created: number;
  superseded: number;
  refused: number;
  applied: boolean;
}

/**
 * Read a supplier's price list (CSV) into offers awaiting review. Two steps like the price sheet: preview
 * first, written only on confirmation. New figures supersede that supplier's earlier open offer for the
 * same listing, configuration and condition; they never touch any public starting price.
 */
export async function importSupplierSheet(text: string, supplierId: number, source: string, actor: string, apply: boolean): Promise<OfferImportResult> {
  if (Buffer.byteLength(text, "utf8") > MAX_OFFER_SHEET_BYTES) throw new PricingError("The sheet is larger than 512 KB. Split it into smaller files.");
  const db = await getDb();
  const supplier = (await db.query<{ id: number; name: string }>("select id, name from suppliers where id = $1", [supplierId])).rows[0];
  if (!supplier) throw new PricingError("Choose which supplier this price list came from.");
  const engines = (
    await db.query<{ id: string; engine_code: string; aliases: string[]; manufacturer: string }>("select id, engine_code, aliases, manufacturer from engines where not is_demo")
  ).rows.map((e) => ({ id: e.id, code: e.engine_code, aliases: e.aliases ?? [], manufacturer: e.manufacturer }));
  const plan: PlannedOfferRow[] = planSupplierSheet(text, engines);
  if (!plan.length)
    throw new PricingError("The sheet has no rows under its header line. Columns: engine_code (or id); cost_eur; and optionally configuration, condition, availability, notes.");
  let created = 0;
  let superseded = 0;
  if (apply) {
    await db.transaction(async (tx) => {
      for (const p of plan) {
        if (p.outcome !== "offer") continue;
        const old = await tx.query<{ id: number; cost_cents: number | null }>(
          `update supplier_offers set status = 'superseded', updated_at = now(), updated_by = $4
            where engine_id = $1 and supplier_id = $2 and configuration = $3 and condition = $5 and status in ('pending_review','approved') returning id, cost_cents`,
          [p.engineId, supplierId, p.configuration, actor, p.condition],
        );
        superseded += old.rows.length;
        const ins = await tx.query<{ id: number }>(
          `insert into supplier_offers (engine_id, supplier_id, configuration, condition, cost_cents, availability, status, ambiguous, review_note, source, source_ref, notes, updated_by)
           values ($1,$2,$3,$4,$5,$6,'pending_review',$7,$8,$9,$10,$11,$12) returning id`,
          [
            p.engineId,
            supplierId,
            p.configuration,
            p.condition,
            p.costCents,
            p.availability,
            p.ambiguous ?? false,
            p.reviewNote,
            source.slice(0, 300) || null,
            p.sourceRef,
            p.notes,
            actor,
          ],
        );
        await tx.query("insert into audit_log (actor, action, entity, entity_id, data) values ($1, 'offer.import', 'engine', $2, $3)", [
          actor,
          p.engineId!,
          JSON.stringify({ offerId: ins.rows[0].id, supplier: supplier.name, costCents: p.costCents, configuration: p.configuration, condition: p.condition, source }),
        ]);
        created++;
      }
    });
  } else {
    created = plan.filter((p) => p.outcome === "offer").length;
  }
  return {
    lines: plan.map((p) => ({ outcome: p.outcome, text: p.text })),
    created,
    superseded,
    refused: plan.filter((p) => p.outcome === "refused").length,
    applied: apply && created > 0,
  };
}

// --- History ---------------------------------------------------------------------------------------------------

export interface PriceHistoryEntry {
  at: string;
  actor: string;
  action: string;
  data: Record<string, unknown>;
}

/** The price trail of one listing, newest first, straight from audit_log. */
export async function priceHistory(engineId: string, limit = 50): Promise<PriceHistoryEntry[]> {
  const db = await getDb();
  const { rows } = await db.query<{ at: unknown; actor: string; action: string; data: unknown }>(
    `select at, actor, action, data from audit_log
      where entity = 'engine' and entity_id = $1 and action in ('engine.price_change','engine.price_bulk','engine.price_import','offer.import','offer.status')
      order by id desc limit $2`,
    [engineId, limit],
  );
  return rows.map((r) => ({ at: iso(r.at)!, actor: r.actor, action: r.action, data: (typeof r.data === "string" ? JSON.parse(r.data) : r.data) as Record<string, unknown> }));
}
