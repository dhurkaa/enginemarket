import "server-only";
import { createDb, migrate, seed } from "@/db/runtime.mjs";
import { log } from "@/lib/log";

export type Row = Record<string, unknown>;
export interface Queryable {
  query: <T = Row>(text: string, params?: unknown[]) => Promise<{ rows: T[] }>;
}
export interface Db extends Queryable {
  kind: "pg" | "pglite";
  transaction: <T>(fn: (tx: Queryable) => Promise<T>) => Promise<T>;
}

const g = globalThis as unknown as { __emDb?: Promise<Db>; __emDbQueries?: number };

/** Statements sent to the database since this server started. Shown by /api/health to whoever holds the jobs secret. */
export const dbQueryCount = () => g.__emDbQueries ?? 0;
const counted =
  (q: Queryable["query"]): Queryable["query"] =>
  (text, params) => {
    g.__emDbQueries = (g.__emDbQueries ?? 0) + 1;
    return q(text, params);
  };

async function open(): Promise<Db> {
  const raw = (await createDb()) as Db;
  const db: Db = { ...raw, query: counted(raw.query), transaction: (fn) => raw.transaction((tx) => fn({ query: counted(tx.query) })) };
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

export async function audit(actor: string, action: string, entity: string, entityId: string | null, data: Record<string, unknown> = {}) {
  try {
    const db = await getDb();
    await db.query("insert into audit_log (actor, action, entity, entity_id, data) values ($1,$2,$3,$4,$5)", [actor, action, entity, entityId, JSON.stringify(data)]);
  } catch (err) {
    log.error("audit entry could not be written", err, { action, entity });
  }
}
