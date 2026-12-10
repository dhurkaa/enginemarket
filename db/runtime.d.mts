type Env = Record<string, string | undefined>;

export interface RuntimeDb {
  kind: "pg" | "pglite";
  query(text: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: { query: RuntimeDb["query"] }) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export function createDb(opts?: { url?: string; pgliteDir?: string; env?: Env; connectionTimeoutMillis?: number }): Promise<RuntimeDb>;

/** How the PostgreSQL connection is encrypted and checked; see the comment in runtime.mjs. */
export function databaseTls(url: string, env?: Env, readFile?: (path: string) => string): { connectionString: string; ssl: false | { rejectUnauthorized: boolean; ca?: string } };
export function migrate(db: unknown, root?: string): Promise<string[]>;
export function seed(db: unknown, root?: string): Promise<number>;
export { normaliseCode, slugify, engineSlug, searchCodes } from "./codes.mjs";
export function seedDemo(db: unknown, root?: string): Promise<number>;
