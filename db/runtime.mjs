/**
 * Database runtime shared by the app (lib/db.ts) and the CLI (scripts/db.mjs).
 *
 * - DATABASE_URL set   → PostgreSQL through `pg` (production: Neon, Supabase, RDS, Vercel Postgres, …)
 * - otherwise          → PGlite, an embedded PostgreSQL, stored in PGLITE_DIR (default .data/pglite).
 *                        PGLITE_DIR=memory:// keeps it in memory (tests).
 *
 * Both speak the same SQL, so migrations and the reservation lock behave identically in development.
 */
import fs from "node:fs";
import path from "node:path";

/**
 * @typedef {{ rows: any[] }} Result
 * @typedef {{ query: (text: string, params?: unknown[]) => Promise<Result> }} Queryable
 * @typedef {Queryable & { kind: "pg" | "pglite", exec: (sql: string) => Promise<void>, transaction: <T>(fn: (tx: Queryable) => Promise<T>) => Promise<T>, close: () => Promise<void> }} Db
 */

/** @returns {Promise<Db>} */
export async function createDb(opts = {}) {
  const url = opts.url ?? process.env.DATABASE_URL;
  if (url) {
    const { default: pg } = await import("pg");
    // numeric → JS number (prices fit comfortably in a double)
    pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));
    const pool = new pg.Pool({
      connectionString: url,
      max: Number(process.env.DATABASE_POOL_MAX ?? 5),
      ssl: /sslmode=require|neon\.tech|supabase/.test(url) ? { rejectUnauthorized: false } : undefined,
    });
    return {
      kind: "pg",
      query: (text, params) => pool.query(text, params),
      exec: async (sql) => {
        await pool.query(sql);
      },
      transaction: async (fn) => {
        const client = await pool.connect();
        try {
          await client.query("begin");
          const out = await fn({ query: (t, p) => client.query(t, p) });
          await client.query("commit");
          return out;
        } catch (err) {
          await client.query("rollback").catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      },
      close: () => pool.end(),
    };
  }
  const { PGlite, types } = await import("@electric-sql/pglite");
  const dir = opts.pgliteDir ?? process.env.PGLITE_DIR ?? path.join(process.cwd(), ".data", "pglite");
  if (!dir.startsWith("memory://")) fs.mkdirSync(dir, { recursive: true });
  const db = await PGlite.create(dir, { parsers: { [types.NUMERIC]: (v) => (v === null ? null : Number(v)) } });
  return {
    kind: "pglite",
    query: (text, params) => db.query(text, params),
    exec: async (sql) => {
      await db.exec(sql);
    },
    transaction: (fn) => db.transaction((tx) => fn({ query: (t, p) => tx.query(t, p) })),
    close: () => db.close(),
  };
}

const migrationsDir = (root) => path.join(root, "db", "migrations");

/** Apply every db/migrations/*.sql not yet recorded, in name order, each in its own transaction. */
export async function migrate(db, root = process.cwd()) {
  await db.exec(`create table if not exists schema_migrations (id text primary key, applied_at timestamptz not null default now())`);
  const files = fs
    .readdirSync(migrationsDir(root))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const applied = new Set((await db.query("select id from schema_migrations")).rows.map((r) => r.id));
  const done = [];
  for (const f of files) {
    if (applied.has(f)) continue;
    const sql = fs.readFileSync(path.join(migrationsDir(root), f), "utf8");
    if (db.kind === "pg") {
      await db.transaction(async (tx) => {
        await tx.query("select pg_advisory_xact_lock(727274)"); // one migrator at a time across instances
        const again = await tx.query("select 1 from schema_migrations where id = $1", [f]);
        if (again.rows.length) return;
        await tx.query(sql);
        await tx.query("insert into schema_migrations (id) values ($1)", [f]);
      });
    } else {
      await db.exec(`begin;\n${sql}\ninsert into schema_migrations (id) values ('${f.replace(/'/g, "''")}');\ncommit;`);
    }
    done.push(f);
  }
  return done;
}

import { engineSlug, normaliseCode, searchCodes, slugify } from "./codes.mjs";
export { engineSlug, normaliseCode, searchCodes, slugify };

/**
 * Load data/inventory.seed.json into the database. Only engines that do not exist yet are inserted, so it is
 * safe to run again; it never overwrites what an administrator has edited.
 */
export async function seed(db, root = process.cwd()) {
  const seedFile = path.join(root, "data", "inventory.seed.json");
  const manifestFile = path.join(root, "data", "media-manifest.json");
  const { engines } = JSON.parse(fs.readFileSync(seedFile, "utf8"));
  const manifest = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, "utf8")) : { listings: {} };
  let inserted = 0;
  for (const e of engines) {
    const did = await db.transaction(async (tx) => {
      const now = new Date().toISOString();
      const res = await tx.query(
        `insert into engines (id, sku, slug, manufacturer, engine_code, aliases, search_codes, family, listing_kind, fuel,
           displacement_cc, power_kw, mileage_km, condition, test_status, grade, stock_status, price_mode, price_eur,
           vat_included, vat_rate, donor, included, inspection, documents, field_status, review_flags, client_notes,
           internal_notes, publication, is_example, reservable, featured, published_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34)
         on conflict (id) do nothing returning id`,
        [
          e.id,
          e.sku ?? `EM-${e.id.slice(3)}-${normaliseCode(e.code)}`,
          engineSlug(e),
          e.manufacturer,
          e.code,
          e.aliases ?? [],
          searchCodes(e),
          e.family,
          e.listingKind,
          e.fuel,
          e.displacementCc,
          e.powerKw,
          e.mileageKm,
          e.condition,
          e.testStatus,
          e.grade,
          e.stockStatus,
          e.price?.mode ?? "on_request",
          e.price?.amountEur ?? null,
          e.price?.vatIncluded ?? null,
          e.price?.vatRate ?? null,
          e.donor ? JSON.stringify(e.donor) : null,
          e.included ?? [],
          e.inspection ? JSON.stringify(e.inspection) : null,
          JSON.stringify(e.documents ?? []),
          JSON.stringify(e.fieldStatus ?? {}),
          JSON.stringify((e.reviewFlags ?? []).map((f) => ({ raisedAt: now, ...f }))),
          e.clientNotes,
          e.internalNotes,
          e.publication,
          e.isExample ?? false,
          e.reservable ?? false,
          e.featured,
          e.publication === "published" ? now : null,
        ],
      );
      if (!res.rows.length) return false;
      let pos = 0;
      for (const f of e.fitments ?? []) {
        await tx.query(
          `insert into engine_fitments (engine_id, make, model, year_from, year_to, note, status, position) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [e.id, f.make, f.model, f.yearFrom, f.yearTo, f.note, f.status, pos++],
        );
      }
      pos = 0;
      for (const p of manifest.listings?.[e.id] ?? []) {
        await tx.query(
          `insert into engine_photos (engine_id, url, alt, role, width, height, position) values ($1,$2,$3,$4,$5,$6,$7)`,
          [e.id, p.url, p.alt, p.role ?? "view", p.width, p.height, pos++],
        );
      }
      return true;
    });
    if (did) inserted++;
  }
  return inserted;
}
