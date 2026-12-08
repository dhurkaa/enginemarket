export function createDb(opts?: { url?: string; pgliteDir?: string }): Promise<unknown>;
export function migrate(db: unknown, root?: string): Promise<string[]>;
export function seed(db: unknown, root?: string): Promise<number>;
export { normaliseCode, slugify, engineSlug, searchCodes } from "./codes.mjs";
