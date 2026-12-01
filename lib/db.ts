/**
 * The app's database handle: one per server process, created on first use. Without DATABASE_URL (local
 * development, tests) the schema is migrated and the seed inventory loaded automatically. With DATABASE_URL
 * run `npm run db:setup` once per environment, or set DB_AUTO_MIGRATE=true to migrate on boot.
 */
import "server-only";
import { createDb, migrate, seed } from "@/db/runtime.mjs";

export type Row = Record<string, unknown>;
export interface Queryable {
  query: <T = Row>(text: string, params?: unknown[]) => Promise<{ rows: T[] }>;
}
export interface Db extends Queryable {
  kind: "pg" | "pglite";
  transaction: <T>(fn: (tx: Queryable) => Promise<T>) => Promise<T>;
}

const g = globalThis as unknown as { __emDb?: Promise<Db> };

async function open(): Promise<Db> {
  const db = (await createDb()) as Db;
  const auto = process.env.DB_AUTO_MIGRATE ?? (process.env.DATABASE_URL ? "false" : "true");
  if (auto === "true") {
    await migrate(db);
    const { rows } = await db.query<{ n: number }>("select count(*)::int as n from engines");
    if (rows[0].n === 0 && process.env.SEED_ON_EMPTY !== "false") await seed(db);
  }
  return db;
}

export function getDb(): Promise<Db> {
  if (!g.__emDb) {
    g.__emDb = open().catch((err) => {
      g.__emDb = undefined;
      throw err;
    });
  }
  return g.__emDb;
}

/** Record who changed what. Never throws: an audit failure must not undo the change itself. */
export async function audit(actor: string, action: string, entity: string, entityId: string | null, data: Record<string, unknown> = {}) {
  try {
    const db = await getDb();
    await db.query("insert into audit_log (actor, action, entity, entity_id, data) values ($1,$2,$3,$4,$5)", [
      actor,
      action,
      entity,
      entityId,
      JSON.stringify(data),
    ]);
  } catch (err) {
    console.error("[audit]", err);
  }
}
