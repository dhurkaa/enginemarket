import fs from "node:fs";
import path from "node:path";

// Settings in a connection address that decide encryption. They are read here and removed before the address
// reaches the driver, which would otherwise let them replace the options built below.
const TLS_PARAMS = ["ssl", "sslmode", "sslrootcert", "sslcert", "sslkey", "sslnegotiation", "uselibpqcompat"];
// Hosted PostgreSQL that is only ever offered over the internet: encrypted even when the address does not say so.
const HOSTED = /(^|\.)(neon\.tech|supabase\.co|supabase\.com)$/i;

const isDeployed = (env) => {
  const v = (env.APP_ENV ?? "").trim().toLowerCase();
  return ["production", "staging", "test", "development"].includes(v) ? v === "production" || v === "staging" : env.NODE_ENV === "production";
};

/** A certificate given in an environment variable: PEM text (line breaks may be written as \n) or its base64. */
const pemFrom = (value) => `${(value.includes("-----BEGIN") ? value.replace(/\\n/g, "\n") : Buffer.from(value, "base64").toString("utf8")).trim()}\n`;

/**
 * Decides how the connection to PostgreSQL is encrypted and checked.
 *
 * When encryption is on, the server's certificate is always verified: it must chain to a trusted authority
 * (the system's, or the one given in DATABASE_CA_CERT / DATABASE_CA_FILE / sslrootcert) and be issued for the
 * host name in the address. An unverified certificate proves nothing — whoever sits between the application
 * and the database can present their own and read every order and password hash.
 *
 * Encryption is on when the address asks for it (any sslmode except "disable"), when a CA is configured, or
 * when the host is a hosted provider. `sslmode=no-verify` and DATABASE_TLS_INSECURE=true switch the check off
 * for a local experiment and are refused in production and staging.
 */
export function databaseTls(rawUrl, env = process.env, readFile = (p) => fs.readFileSync(p, "utf8")) {
  const url = new URL(rawUrl);
  const mode = (url.searchParams.get("sslmode") ?? (["true", "1"].includes(url.searchParams.get("ssl") ?? "") ? "require" : "")).toLowerCase();
  const rootCert = url.searchParams.get("sslrootcert");
  for (const k of TLS_PARAMS) url.searchParams.delete(k);
  const connectionString = url.toString();

  if (mode === "disable") return { connectionString, ssl: false };
  const inline = (env.DATABASE_CA_CERT ?? "").trim();
  const file = (env.DATABASE_CA_FILE ?? "").trim() || rootCert;
  const ca = inline ? pemFrom(inline) : file ? readFile(file) : undefined;
  if (ca !== undefined && !ca.includes("-----BEGIN CERTIFICATE-----")) throw new Error("The database CA certificate is not a PEM certificate.");
  if (!mode && !ca && !HOSTED.test(url.hostname)) return { connectionString, ssl: false };

  if (mode === "no-verify" || env.DATABASE_TLS_INSECURE === "true") {
    if (isDeployed(env)) throw new Error("The database certificate must be verified in production and staging: remove sslmode=no-verify / DATABASE_TLS_INSECURE.");
    return { connectionString, ssl: { rejectUnauthorized: false } };
  }
  return { connectionString, ssl: { rejectUnauthorized: true, ...(ca ? { ca } : {}) } };
}

export async function createDb(opts = {}) {
  const url = opts.url ?? process.env.DATABASE_URL;
  if (url) {
    const { default: pg } = await import("pg");
    pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));
    const { connectionString, ssl } = databaseTls(url, opts.env ?? process.env);
    const pool = new pg.Pool({
      connectionString,
      max: Number(process.env.DATABASE_POOL_MAX ?? 5),
      ssl,
      ...(opts.connectionTimeoutMillis ? { connectionTimeoutMillis: opts.connectionTimeoutMillis } : {}),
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

export async function migrate(db, root = process.cwd()) {
  const ledger = `create table if not exists schema_migrations (id text primary key, applied_at timestamptz not null default now())`;
  if (db.kind === "pg") {
    await db.transaction(async (tx) => {
      await tx.query("select pg_advisory_xact_lock(727274)");
      await tx.query(ledger);
    });
  } else {
    await db.exec(ledger);
  }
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
      const ran = await db.transaction(async (tx) => {
        await tx.query("select pg_advisory_xact_lock(727274)");
        const again = await tx.query("select 1 from schema_migrations where id = $1", [f]);
        if (again.rows.length) return false;
        await tx.query(sql);
        await tx.query("insert into schema_migrations (id) values ($1)", [f]);
        return true;
      });
      if (ran) done.push(f);
    } else {
      await db.exec(`begin;\n${sql}\ninsert into schema_migrations (id) values ('${f.replace(/'/g, "''")}');\ncommit;`);
      done.push(f);
    }
  }
  return done;
}

import { engineSlug, normaliseCode, searchCodes, slugify } from "./codes.mjs";
export { engineSlug, normaliseCode, searchCodes, slugify };

/**
 * Fills an empty database with the invented listings of data/demo.seed.json, each marked as a demo listing
 * and as an example record. Refuses a database that holds any listing that is not a demo listing: demo data
 * is never put next to real data. Returns how many listings were inserted.
 */
export async function seedDemo(db, root = process.cwd()) {
  const real = await db.query("select count(*)::int as n from engines where not is_demo");
  if (real.rows[0].n > 0) throw new Error(`Demo listings are not loaded into a database that holds ${real.rows[0].n} real listing(s).`);
  const { engines } = JSON.parse(fs.readFileSync(path.join(root, "data", "demo.seed.json"), "utf8"));
  let inserted = 0;
  for (const e of engines) {
    if (!/^em-9\d{3}$/.test(e.id)) throw new Error(`Demo listing ${e.id}: demo ids are em-9000 to em-9999.`);
    const did = await db.transaction(async (tx) => {
      const now = new Date().toISOString();
      const res = await tx.query(
        `insert into engines (id, sku, slug, manufacturer, engine_code, aliases, search_codes, family, listing_kind, fuel,
           displacement_cc, power_kw, mileage_km, condition, test_status, stock_status, price_mode, price_eur, vat_included, vat_rate,
           included, documents, field_status, review_flags, client_notes, publication, is_example, is_demo, featured, published_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,'[]',$22,'[]',$23,'published',true,true,$24,$25)
         on conflict (id) do nothing returning id`,
        [
          e.id,
          `DEMO-${e.id.slice(3)}`,
          engineSlug(e),
          e.manufacturer,
          e.code,
          [],
          searchCodes(e),
          e.family,
          e.listingKind,
          e.fuel,
          e.displacementCc,
          e.powerKw ?? null,
          e.mileageKm ?? null,
          e.condition ?? null,
          e.testStatus ?? "unknown",
          e.stockStatus,
          e.price ? "fixed" : "on_request",
          e.price?.amountEur ?? null,
          e.price ? true : null,
          e.price?.vatRate ?? null,
          e.included ?? [],
          JSON.stringify(e.fieldStatus ?? {}),
          "Invented for the demonstration. Not a real unit.",
          e.featured ?? null,
          now,
        ],
      );
      if (!res.rows.length) return false;
      let pos = 0;
      for (const p of e.photos ?? []) {
        await tx.query(`insert into engine_photos (engine_id, url, alt, role, width, height, position) values ($1,$2,$3,'view',$4,$5,$6)`, [
          e.id,
          p.url,
          p.alt,
          p.width,
          p.height,
          pos++,
        ]);
      }
      return true;
    });
    if (did) inserted++;
  }
  if (inserted > 0) {
    await db.query("insert into settings (key, value, updated_by) values ('ordering', $1, 'demo') on conflict (key) do nothing", [
      JSON.stringify({
        enabled: true,
        confirmBeforePayment: false,
        holdHours: 72,
        shippingVatRate: 0.23,
        rates: { SK: 120, CZ: 140, AT: 160, DE: 190 },
        homeCountry: "SK",
        foreignConsumerVat: "origin",
      }),
    ]);
  }
  return inserted;
}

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
        await tx.query(`insert into engine_fitments (engine_id, make, model, year_from, year_to, note, status, position) values ($1,$2,$3,$4,$5,$6,$7,$8)`, [
          e.id,
          f.make,
          f.model,
          f.yearFrom,
          f.yearTo,
          f.note,
          f.status,
          pos++,
        ]);
      }
      pos = 0;
      for (const p of manifest.listings?.[e.id] ?? []) {
        await tx.query(`insert into engine_photos (engine_id, url, alt, role, width, height, position) values ($1,$2,$3,$4,$5,$6,$7)`, [
          e.id,
          p.url,
          p.alt,
          p.role ?? "view",
          p.width,
          p.height,
          pos++,
        ]);
      }
      return true;
    });
    if (did) inserted++;
  }
  await seedSupplierOffers(db, root);
  return inserted;
}

/**
 * Supplier offers from data/supplier-prices.seed.json: the figures the business already holds on paper,
 * filed as offers awaiting review. Idempotent — a supplier, listing, configuration and condition that
 * already has any offer is left alone — and it never writes a public price: adopting an offer is the
 * administrator's act, in the admin, every time.
 */
export async function seedSupplierOffers(db, root = process.cwd()) {
  const file = path.join(root, "data", "supplier-prices.seed.json");
  if (!fs.existsSync(file)) return 0;
  const { supplier, source, offers } = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!supplier?.name || !Array.isArray(offers) || !offers.length) return 0;
  return db.transaction(async (tx) => {
    const sup = await tx.query(`insert into suppliers (name, notes) values ($1, $2) on conflict (name) do update set name = excluded.name returning id`, [
      supplier.name,
      supplier.notes ?? null,
    ]);
    const supplierId = sup.rows[0].id;
    let created = 0;
    for (const o of offers) {
      if (!o.engineId || !(o.costEur > 0)) continue;
      const exists = await tx.query(
        `select 1 from engines e where e.id = $1
           and (exists (select 1 from supplier_offers so where so.engine_id = $1 and so.supplier_id = $2 and so.configuration = $3 and so.condition = $4)) = false`,
        [o.engineId, supplierId, o.configuration ?? "unspecified", o.condition ?? "unknown"],
      );
      if (!exists.rows.length) continue;
      await tx.query(
        `insert into supplier_offers (engine_id, supplier_id, configuration, condition, cost_cents, status, source, source_ref, notes)
         values ($1,$2,$3,$4,$5,'pending_review',$6,$7,$8)`,
        [o.engineId, supplierId, o.configuration ?? "unspecified", o.condition ?? "unknown", Math.round(o.costEur * 100), source ?? null, o.code ?? null, o.notes ?? null],
      );
      created++;
    }
    return created;
  });
}
