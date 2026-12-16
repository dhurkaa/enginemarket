import { demoMode } from "@/lib/demo";
import "server-only";
import { invalidate } from "@/lib/cache";
import { getDb, type Queryable } from "@/lib/db";
import { engineSlug, normaliseCode, searchCodes } from "@/db/codes.mjs";
import { deleteBlobs, forgetObjects } from "@/lib/media";
import { toPublic } from "./rules";
import type { Engine, Facets, Fitment, Fuel, ListingKind, Photo, PublicEngine, StockPage, StockQuery } from "./types";

export const PAGE_SIZE = 24;

/** A change to a listing is visible to visitors at once: the cached catalogue (lib/inventory/public.ts) is dropped. */
const changesCatalogue =
  <A extends unknown[], R>(fn: (...args: A) => Promise<R>) =>
  async (...args: A): Promise<R> => {
    try {
      return await fn(...args);
    } finally {
      invalidate("inventory");
    }
  };

type EngineRow = Record<string, unknown> & { id: string };

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v == null ? null : String(v));
const json = <T>(v: unknown, fallback: T): T => {
  if (v == null) return fallback;
  if (typeof v === "string") {
    try {
      return JSON.parse(v) as T;
    } catch {
      return fallback;
    }
  }
  return v as T;
};

function rowToEngine(r: EngineRow, fitments: Fitment[], photos: Photo[]): Engine {
  return {
    id: r.id,
    sku: String(r.sku),
    slug: String(r.slug),
    manufacturer: String(r.manufacturer),
    code: String(r.engine_code),
    aliases: (r.aliases as string[]) ?? [],
    family: (r.family as string) ?? null,
    listingKind: r.listing_kind as ListingKind,
    fuel: (r.fuel as Fuel) ?? null,
    displacementCc: (r.displacement_cc as number) ?? null,
    powerKw: (r.power_kw as number) ?? null,
    mileageKm: (r.mileage_km as number) ?? null,
    condition: r.condition as Engine["condition"],
    testStatus: r.test_status as Engine["testStatus"],
    grade: (r.grade as Engine["grade"]) ?? null,
    stockStatus: r.stock_status as Engine["stockStatus"],
    price: {
      mode: r.price_mode as Engine["price"]["mode"],
      amountEur: r.price_eur == null ? null : Number(r.price_eur),
      vatIncluded: (r.vat_included as boolean) ?? null,
      vatRate: r.vat_rate == null ? null : Number(r.vat_rate),
    },
    pricing: {
      startingPriceCents: r.starting_price_cents == null ? null : Number(r.starting_price_cents),
      startingSource: (r.starting_price_source as string) ?? null,
      startingUpdatedAt: iso(r.starting_price_updated_at),
      startingUpdatedBy: (r.starting_price_updated_by as string) ?? null,
      supplierCostCents: r.supplier_cost_cents == null ? null : Number(r.supplier_cost_cents),
      preferredSupplierId: r.preferred_supplier_id == null ? null : Number(r.preferred_supplier_id),
      notes: (r.pricing_notes as string) ?? null,
    },
    donor: json(r.donor, null),
    included: (r.included as string[]) ?? [],
    inspection: json(r.inspection, null),
    documents: json(r.documents, []),
    fitments,
    photos,
    fieldStatus: json(r.field_status, {}),
    reviewFlags: json(r.review_flags, []),
    clientNotes: (r.client_notes as string) ?? null,
    internalNotes: (r.internal_notes as string) ?? null,
    publication: r.publication as Engine["publication"],
    isExample: Boolean(r.is_example),
    isDemo: Boolean(r.is_demo),
    reservable: Boolean(r.reservable),
    featured: (r.featured as number) ?? null,
    createdAt: iso(r.created_at)!,
    updatedAt: iso(r.updated_at)!,
    publishedAt: iso(r.published_at),
  };
}

async function hydrate(db: Queryable, rows: EngineRow[]): Promise<Engine[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [fits, photos] = await Promise.all([
    db.query<Record<string, unknown>>("select id, engine_id, make, model, year_from, year_to, note, status from engine_fitments where engine_id = any($1) order by position, id", [
      ids,
    ]),
    db.query<Record<string, unknown>>("select id, engine_id, url, alt, role, width, height, position from engine_photos where engine_id = any($1) order by position, created_at", [
      ids,
    ]),
  ]);
  const fBy = new Map<string, Fitment[]>();
  for (const f of fits.rows) {
    const list = fBy.get(String(f.engine_id)) ?? [];
    list.push({
      id: Number(f.id),
      make: String(f.make),
      model: String(f.model),
      yearFrom: (f.year_from as number) ?? null,
      yearTo: (f.year_to as number) ?? null,
      note: (f.note as string) ?? null,
      status: f.status as Fitment["status"],
    });
    fBy.set(String(f.engine_id), list);
  }
  const pBy = new Map<string, Photo[]>();
  for (const p of photos.rows) {
    const list = pBy.get(String(p.engine_id)) ?? [];
    list.push({
      id: String(p.id),
      url: String(p.url),
      alt: String(p.alt ?? ""),
      role: p.role as Photo["role"],
      width: (p.width as number) ?? null,
      height: (p.height as number) ?? null,
      position: Number(p.position),
    });
    pBy.set(String(p.engine_id), list);
  }
  return rows.map((r) => rowToEngine(r, fBy.get(r.id) ?? [], pBy.get(r.id) ?? []));
}

async function activeHolds(db: Queryable, ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const { rows } = await db.query<{ engine_id: string; ends_at: Date | string }>(
    "select engine_id, max(ends_at) as ends_at from reservations where engine_id = any($1) and status = 'active' and ends_at > now() group by engine_id",
    [ids],
  );
  return new Map(rows.map((r) => [r.engine_id, iso(r.ends_at)!]));
}

async function publicView(db: Queryable, engines: Engine[]): Promise<PublicEngine[]> {
  const holds = await activeHolds(
    db,
    engines.map((e) => e.id),
  );
  return engines.map((e) => toPublic(e, holds.get(e.id) ?? null));
}

// What the storefront may show. In a shop: published listings that are not example records. In demo mode
// (lib/demo.ts): published demo listings, and only those. The mode is fixed when the server starts.
const PUBLIC_WHERE = demoMode() ? "publication = 'published' and is_demo = true" : "publication = 'published' and is_example = false";

/** A listing's engine family by its short name: "B58" from "B58 · 3.0 l inline-six turbo". */
const FAMILY_NAME = "btrim(split_part(coalesce(family, ''), ' · ', 1))";

function buildWhere(q: StockQuery, params: unknown[]): string {
  const where = [PUBLIC_WHERE, "stock_status <> 'sold'"];
  if (q.q) {
    const n = normaliseCode(q.q);
    const words = q.q.toLowerCase().split(/\s+/).filter(Boolean);
    const parts: string[] = [];
    if (n) {
      params.push(`%${n}%`);
      parts.push(`search_codes like $${params.length}`);
    }
    if (words.length) {
      const wordConds = words.map((w) => {
        params.push(`%${w}%`);
        const i = params.length;
        return `(lower(manufacturer) like $${i} or lower(coalesce(family,'')) like $${i} or exists (select 1 from engine_fitments f where f.engine_id = engines.id and f.status in ('verified','client_stated','reference') and lower(f.make || ' ' || f.model) like $${i}))`;
      });
      parts.push(`(${wordConds.join(" and ")})`);
    }
    if (parts.length) where.push(`(${parts.join(" or ")})`);
  }
  if (q.make) {
    params.push(q.make);
    where.push(`manufacturer = $${params.length}`);
  }
  if (q.fuel) {
    params.push(q.fuel);
    where.push(`fuel = $${params.length} and field_status->>'fuel' in ('verified','client_stated','reference')`);
  }
  if (q.kind) {
    params.push(q.kind);
    where.push(`listing_kind = $${params.length} and field_status->>'listingKind' in ('verified','client_stated','reference')`);
  }
  if (q.families?.length) {
    params.push(q.families);
    where.push(`${FAMILY_NAME} = any($${params.length})`);
  }
  if (q.makes?.length) {
    params.push(q.makes);
    where.push(`manufacturer = any($${params.length})`);
  }
  if (q.fuels?.length) {
    params.push(q.fuels);
    where.push(`fuel = any($${params.length}) and field_status->>'fuel' in ('verified','client_stated','reference')`);
  }
  if (q.kinds?.length) {
    params.push(q.kinds);
    where.push(`listing_kind = any($${params.length}) and field_status->>'listingKind' in ('verified','client_stated','reference')`);
  }
  if (q.availability === "in_stock") where.push("stock_status = 'available'");
  return where.join(" and ");
}

const VERIFIED_PRICE = "(price_mode = 'fixed' and price_eur is not null and field_status->>'price' = 'verified')";
/** What the storefront can order a listing by: the exact verified price, else the advertised starting price. */
const EFFECTIVE_PRICE = `coalesce(case when ${VERIFIED_PRICE} then price_eur end, starting_price_cents / 100.0)`;

export async function queryPublicStock(q: StockQuery): Promise<StockPage> {
  const db = await getDb();
  const params: unknown[] = [];
  const where = buildWhere(q, params);
  const count = await db.query<{ n: number }>(`select count(*)::int as n from engines where ${where}`, [...params]);
  const exact = q.q ? normaliseCode(q.q) : "";
  let order = "coalesce(featured, 1000), updated_at desc";
  if (q.sort === "newest") order = "coalesce(published_at, created_at) desc";
  else if (q.sort === "code") order = "engine_code asc";
  else if (q.sort === "price-asc") order = `(${EFFECTIVE_PRICE} is not null) desc, ${EFFECTIVE_PRICE} asc nulls last`;
  else if (q.sort === "price-desc") order = `(${EFFECTIVE_PRICE} is not null) desc, ${EFFECTIVE_PRICE} desc nulls last`;
  else if (exact) {
    params.push(exact);
    order = `(upper(regexp_replace(engine_code, '[^A-Za-z0-9]', '', 'g')) = $${params.length}) desc, ${order}`;
  }
  const total = count.rows[0].n;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(Math.max(1, q.page ?? 1), pages);
  params.push(PAGE_SIZE, (page - 1) * PAGE_SIZE);
  const { rows } = await db.query<EngineRow>(`select * from engines where ${where} order by ${order}, id limit $${params.length - 1} offset $${params.length}`, params);
  return { items: await publicView(db, await hydrate(db, rows)), total, page, pageSize: PAGE_SIZE, pages };
}

export async function getFacets(): Promise<Facets> {
  const db = await getDb();
  const base = `from engines where ${PUBLIC_WHERE} and stock_status <> 'sold'`;
  const [makes, fuels, kinds, families, prices, total, inStock] = await Promise.all([
    db.query<{ value: string; count: number }>(`select manufacturer as value, count(*)::int as count ${base} group by 1 order by 2 desc, 1`),
    db.query<{ value: Fuel; count: number }>(
      `select fuel as value, count(*)::int as count ${base} and fuel is not null and field_status->>'fuel' in ('verified','client_stated','reference') group by 1 order by 2 desc`,
    ),
    db.query<{ value: ListingKind; count: number }>(
      `select listing_kind as value, count(*)::int as count ${base} and listing_kind <> 'unknown' and field_status->>'listingKind' in ('verified','client_stated','reference') group by 1 order by 2 desc`,
    ),
    db.query<{ value: string; count: number }>(`select ${FAMILY_NAME} as value, count(*)::int as count ${base} and ${FAMILY_NAME} <> '' group by 1 order by 2 desc, 1 limit 40`),
    db.query<{ n: number }>(`select count(*)::int as n ${base} and ${EFFECTIVE_PRICE} is not null`),
    db.query<{ n: number }>(`select count(*)::int as n ${base}`),
    db.query<{ n: number }>(`select count(*)::int as n ${base} and stock_status = 'available'`),
  ]);
  return { makes: makes.rows, fuels: fuels.rows, kinds: kinds.rows, families: families.rows, hasPrices: prices.rows[0].n > 0, total: total.rows[0].n, inStock: inStock.rows[0].n };
}

export async function getPublicEngineBySlug(slug: string): Promise<PublicEngine | null> {
  const m = slug.match(/(em-\d{4,})$/);
  if (!m) return null;
  return getPublicEngineById(m[1]);
}

export async function getPublicEngineById(id: string): Promise<PublicEngine | null> {
  const db = await getDb();
  const { rows } = await db.query<EngineRow>(`select * from engines where id = $1 and ${PUBLIC_WHERE}`, [id]);
  if (!rows.length) return null;
  const [e] = await publicView(db, await hydrate(db, rows));
  return e;
}

/** Public listings for a set of ids, in the order asked for. Unknown or unpublished ids are left out. */
export async function getPublicEnginesByIds(ids: string[]): Promise<PublicEngine[]> {
  const clean = [...new Set(ids.filter((id) => /^em-\d{4,9}$/.test(id)))].slice(0, 40);
  if (!clean.length) return [];
  const db = await getDb();
  const { rows } = await db.query<EngineRow>(`select * from engines where id = any($1::text[]) and ${PUBLIC_WHERE}`, [clean]);
  const found = await publicView(db, await hydrate(db, rows));
  return clean.flatMap((id) => found.filter((e) => e.id === id));
}

export async function getFeatured(limit = 6): Promise<PublicEngine[]> {
  const db = await getDb();
  const { rows } = await db.query<EngineRow>(
    `select * from engines where ${PUBLIC_WHERE} and stock_status <> 'sold'
       and exists (select 1 from engine_photos p where p.engine_id = engines.id)
     order by coalesce(featured, 1000), updated_at desc limit $1`,
    [limit],
  );
  return publicView(db, await hydrate(db, rows));
}

export async function getRelated(e: PublicEngine, limit = 3): Promise<PublicEngine[]> {
  const db = await getDb();
  const family = normaliseCode(e.code).slice(0, 3);
  const { rows } = await db.query<EngineRow>(
    `select * from engines where ${PUBLIC_WHERE} and stock_status <> 'sold' and id <> $1
       and (search_codes like $2 or manufacturer = $3)
     order by (search_codes like $2) desc, coalesce(featured, 1000) limit $4`,
    [e.id, `%${family}%`, e.manufacturer, limit],
  );
  return publicView(db, await hydrate(db, rows));
}

export async function publicSlugs(): Promise<{ id: string; slug: string; updatedAt: string; photo: string | null }[]> {
  const db = await getDb();
  const { rows } = await db.query<{ id: string; slug: string; updated_at: Date | string; photo: string | null }>(
    `select id, slug, updated_at, (select url from engine_photos p where p.engine_id = engines.id order by position limit 1) as photo
       from engines where ${PUBLIC_WHERE} order by id`,
  );
  return rows.map((r) => ({ id: r.id, slug: r.slug, updatedAt: iso(r.updated_at)!, photo: r.photo }));
}

export async function countPublic(): Promise<{ listings: number; makes: number; withPhotos: number }> {
  const db = await getDb();
  const { rows } = await db.query<{ listings: number; makes: number; with_photos: number }>(
    `select count(*)::int as listings, count(distinct manufacturer)::int as makes,
            count(*) filter (where exists (select 1 from engine_photos p where p.engine_id = engines.id))::int as with_photos
       from engines where ${PUBLIC_WHERE} and stock_status <> 'sold'`,
  );
  return { listings: rows[0].listings, makes: rows[0].makes, withPhotos: rows[0].with_photos };
}

/** What the admin's list can be ordered by, and the column behind each. Listed here so that nothing typed into an address reaches SQL. */
export const ADMIN_SORTS = {
  id: "id",
  code: "engine_code",
  maker: "manufacturer",
  publication: "publication",
  stock: "stock_status",
  price: "price_eur",
  updated: "updated_at",
} as const;
export type AdminSort = keyof typeof ADMIN_SORTS;
export const ADMIN_PAGE_SIZE = 50;

export interface AdminListFilter {
  q?: string;
  publication?: string;
  stock?: string;
  flagged?: boolean;
  sort?: AdminSort;
  dir?: "asc" | "desc";
}

function adminWhere(f: AdminListFilter, params: unknown[]): string {
  const where: string[] = ["true"];
  if (f.q) {
    params.push(`%${normaliseCode(f.q)}%`, `%${f.q.toLowerCase()}%`);
    where.push(`(search_codes like $${params.length - 1} or lower(manufacturer) like $${params.length} or id like $${params.length})`);
  }
  if (f.publication) {
    params.push(f.publication);
    where.push(`publication = $${params.length}`);
  }
  if (f.stock) {
    params.push(f.stock);
    where.push(`stock_status = $${params.length}`);
  }
  if (f.flagged) where.push("jsonb_array_length(review_flags) > 0");
  return where.join(" and ");
}

function adminOrder(f: AdminListFilter): string {
  const col = ADMIN_SORTS[f.sort ?? "id"] ?? "id";
  const dir = f.dir === "desc" ? "desc" : "asc";
  // Listings without a price come last whichever way prices are ordered; the id settles ties, so pages never overlap.
  return `${col} ${dir}${col === "price_eur" ? " nulls last" : ""}, id asc`;
}

/** Every listing that matches, in order. For exports and for small lists; the admin's own list is paged. */
export async function listEnginesForAdmin(f: AdminListFilter = {}): Promise<Engine[]> {
  const db = await getDb();
  const params: unknown[] = [];
  const where = adminWhere(f, params);
  const { rows } = await db.query<EngineRow>(`select * from engines where ${where} order by ${adminOrder(f)}`, params);
  return hydrate(db, rows);
}

export interface AdminPage {
  items: Engine[];
  total: number;
  page: number;
  pages: number;
  pageSize: number;
}

/** One page of the admin's list. A page number past the end gives the last page. */
export async function pageEnginesForAdmin(f: AdminListFilter = {}, pageWanted = 1, pageSize = ADMIN_PAGE_SIZE): Promise<AdminPage> {
  const db = await getDb();
  const params: unknown[] = [];
  const where = adminWhere(f, params);
  const total = (await db.query<{ n: number }>(`select count(*)::int as n from engines where ${where}`, [...params])).rows[0].n;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, Math.floor(pageWanted) || 1), pages);
  params.push(pageSize, (page - 1) * pageSize);
  const { rows } = await db.query<EngineRow>(`select * from engines where ${where} order by ${adminOrder(f)} limit $${params.length - 1} offset $${params.length}`, params);
  return { items: await hydrate(db, rows), total, page, pages, pageSize };
}

/** The listings of a filter as rows of the price sheet (lib/inventory/price-sheet.mjs), for the export. */
export async function sheetRowsForAdmin(f: AdminListFilter = {}) {
  const db = await getDb();
  const params: unknown[] = [];
  const where = adminWhere(f, params);
  const { rows } = await db.query<{
    id: string;
    slug: string;
    manufacturer: string;
    engine_code: string;
    listing_kind: string;
    stock_status: string;
    price_mode: string;
    price_eur: number | null;
    vat_included: boolean | null;
    vat_rate: number | null;
    publication: string;
    is_example: boolean;
    photos: number;
  }>(
    `select id, slug, manufacturer, engine_code, listing_kind, stock_status, price_mode, price_eur, vat_included, vat_rate, publication, is_example,
            (select count(*)::int from engine_photos p where p.engine_id = engines.id) as photos
       from engines where ${where} order by ${adminOrder(f)}`,
    params,
  );
  return rows;
}

export async function getEngineForAdmin(id: string): Promise<Engine | null> {
  const db = await getDb();
  const { rows } = await db.query<EngineRow>("select * from engines where id = $1", [id]);
  return rows.length ? (await hydrate(db, rows))[0] : null;
}

export async function nextEngineId(): Promise<string> {
  const db = await getDb();
  const { rows } = await db.query<{ n: number | null }>("select max(substring(id from 4)::int) as n from engines");
  return `em-${String((rows[0].n ?? 0) + 1).padStart(4, "0")}`;
}

// `pricing` is not part of the editor's save: the stewardship columns change only through
// lib/inventory/pricing.ts, which writes the audit entry beside every amount.
export type EngineInput = Omit<Engine, "id" | "sku" | "slug" | "photos" | "createdAt" | "updatedAt" | "publishedAt" | "reviewFlags" | "pricing"> & {
  id?: string;
  sku?: string;
  reviewFlags: Engine["reviewFlags"];
};

export const saveEngine = changesCatalogue(saveEngineImpl);
async function saveEngineImpl(input: EngineInput): Promise<Engine> {
  const db = await getDb();
  const id = input.id ?? (await nextEngineId());
  const slug = engineSlug({ code: input.code, manufacturer: input.manufacturer, id });
  const sku = input.sku?.trim() || `EM-${id.slice(3)}-${normaliseCode(input.code)}`;
  await db.transaction(async (tx) => {
    const prev = await tx.query<{ publication: string; published_at: unknown }>("select publication, published_at from engines where id = $1 for update", [id]);
    const publishedAt = input.publication === "published" ? (prev.rows[0]?.published_at ?? new Date().toISOString()) : (prev.rows[0]?.published_at ?? null);
    const values = [
      id,
      sku,
      slug,
      input.manufacturer.trim(),
      input.code.trim(),
      input.aliases,
      searchCodes({ code: input.code, aliases: input.aliases }),
      input.family,
      input.listingKind,
      input.fuel,
      input.displacementCc,
      input.powerKw,
      input.mileageKm,
      input.condition,
      input.testStatus,
      input.grade,
      input.stockStatus,
      input.price.mode,
      input.price.mode === "fixed" ? input.price.amountEur : null,
      input.price.vatIncluded,
      input.price.vatRate,
      input.donor ? JSON.stringify(input.donor) : null,
      input.included,
      input.inspection ? JSON.stringify(input.inspection) : null,
      JSON.stringify(input.documents),
      JSON.stringify(input.fieldStatus),
      JSON.stringify(input.reviewFlags),
      input.clientNotes,
      input.internalNotes,
      input.publication,
      input.isExample,
      input.reservable,
      input.featured,
      publishedAt,
    ];
    if (prev.rows.length) {
      await tx.query(
        `update engines set sku=$2, slug=$3, manufacturer=$4, engine_code=$5, aliases=$6, search_codes=$7, family=$8, listing_kind=$9,
           fuel=$10, displacement_cc=$11, power_kw=$12, mileage_km=$13, condition=$14, test_status=$15, grade=$16, stock_status=$17,
           price_mode=$18, price_eur=$19, vat_included=$20, vat_rate=$21, donor=$22, included=$23, inspection=$24, documents=$25,
           field_status=$26, review_flags=$27, client_notes=$28, internal_notes=$29, publication=$30, is_example=($31 or is_demo), reservable=$32,
           featured=$33, published_at=$34, updated_at=now()
         where id=$1`,
        values,
      );
    } else {
      await tx.query(
        `insert into engines (id, sku, slug, manufacturer, engine_code, aliases, search_codes, family, listing_kind, fuel, displacement_cc,
           power_kw, mileage_km, condition, test_status, grade, stock_status, price_mode, price_eur, vat_included, vat_rate, donor, included,
           inspection, documents, field_status, review_flags, client_notes, internal_notes, publication, is_example, reservable, featured, published_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34)`,
        values,
      );
    }
    await tx.query("delete from engine_fitments where engine_id = $1", [id]);
    let pos = 0;
    for (const f of input.fitments) {
      await tx.query("insert into engine_fitments (engine_id, make, model, year_from, year_to, note, status, position) values ($1,$2,$3,$4,$5,$6,$7,$8)", [
        id,
        f.make,
        f.model,
        f.yearFrom,
        f.yearTo,
        f.note,
        f.status,
        pos++,
      ]);
    }
  });
  return (await getEngineForAdmin(id))!;
}

export const setPublication = changesCatalogue(setPublicationImpl);
async function setPublicationImpl(id: string, publication: Engine["publication"]) {
  const db = await getDb();
  await db.query(
    `update engines set publication = $2, updated_at = now(),
       published_at = case when $2 = 'published' then coalesce(published_at, now()) else published_at end where id = $1`,
    [id, publication],
  );
}

export const setStockStatus = changesCatalogue(setStockStatusImpl);
async function setStockStatusImpl(id: string, status: Engine["stockStatus"]) {
  const db = await getDb();
  await db.query("update engines set stock_status = $2, updated_at = now() where id = $1", [id, status]);
}

export const deleteEngine = changesCatalogue(deleteEngineImpl);
async function deleteEngineImpl(id: string) {
  const db = await getDb();
  const stored = await db.transaction(async (tx) => {
    const blobs = await tx.query<{ blob_id: string }>("select blob_id from engine_photos where engine_id = $1 and blob_id is not null", [id]);
    await tx.query("delete from engines where id = $1", [id]);
    return deleteBlobs(
      tx,
      blobs.rows.map((b) => b.blob_id),
    );
  });
  await forgetObjects(stored);
}

export const addPhoto = changesCatalogue(addPhotoImpl);
async function addPhotoImpl(engineId: string, p: { url: string; blobId: string | null; alt: string; width: number | null; height: number | null }) {
  const db = await getDb();
  await db.query(
    `insert into engine_photos (engine_id, url, blob_id, alt, width, height, position)
     values ($1,$2,$3,$4,$5,$6, coalesce((select max(position) + 1 from engine_photos where engine_id = $1), 0))`,
    [engineId, p.url, p.blobId, p.alt, p.width, p.height],
  );
  await db.query("update engines set updated_at = now() where id = $1", [engineId]);
}

export const movePhoto = changesCatalogue(movePhotoImpl);
async function movePhotoImpl(engineId: string, photoId: string, dir: -1 | 1) {
  const db = await getDb();
  await db.transaction(async (tx) => {
    const { rows } = await tx.query<{ id: string }>("select id from engine_photos where engine_id = $1 order by position, created_at for update", [engineId]);
    const ids = rows.map((r) => r.id);
    const i = ids.indexOf(photoId);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    for (let k = 0; k < ids.length; k++) await tx.query("update engine_photos set position = $2 where id = $1", [ids[k], k]);
  });
}

export const updatePhoto = changesCatalogue(updatePhotoImpl);
async function updatePhotoImpl(engineId: string, photoId: string, alt: string, role: Photo["role"]) {
  const db = await getDb();
  await db.query("update engine_photos set alt = $3, role = $4 where id = $2 and engine_id = $1", [engineId, photoId, alt, role]);
}

export const removePhoto = changesCatalogue(removePhotoImpl);
async function removePhotoImpl(engineId: string, photoId: string) {
  const db = await getDb();
  const stored = await db.transaction(async (tx) => {
    const { rows } = await tx.query<{ blob_id: string | null }>("delete from engine_photos where id = $2 and engine_id = $1 returning blob_id", [engineId, photoId]);
    return rows[0]?.blob_id ? deleteBlobs(tx, [rows[0].blob_id]) : [];
  });
  await forgetObjects(stored);
}
