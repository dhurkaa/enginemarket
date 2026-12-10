import "server-only";
import { getDb } from "@/lib/db";

// Views a member of staff saved for themselves: a name for a set of filters on one of the admin's lists.
// A view is the list's own query string; only the keys that list understands are kept, so a saved view can
// never carry anything but filters.

export const FILTER_SCOPES = {
  inventory: ["q", "publication", "stock", "flagged", "sort", "dir"],
  orders: ["q", "status", "attention", "assigned"],
  leads: ["q", "status", "kind", "assigned"],
} as const;
export type FilterScope = keyof typeof FILTER_SCOPES;
export const isFilterScope = (v: unknown): v is FilterScope => typeof v === "string" && v in FILTER_SCOPES;
export const MAX_VIEWS = 20;

export interface SavedFilter {
  id: string;
  name: string;
  query: string;
}

/** A query string reduced to the filters of its list, in a fixed order, so equal views are stored equal. */
export function cleanQuery(scope: FilterScope, raw: string): string {
  const input = new URLSearchParams(raw.replace(/^\?/, ""));
  const out = new URLSearchParams();
  for (const key of FILTER_SCOPES[scope]) {
    const v = (input.get(key) ?? "").trim().slice(0, 80);
    if (v) out.set(key, v);
  }
  return out.toString();
}

export async function listSavedFilters(userId: string, scope: FilterScope): Promise<SavedFilter[]> {
  const db = await getDb();
  const { rows } = await db.query<SavedFilter>("select id, name, query from saved_filters where user_id = $1 and scope = $2 order by lower(name)", [userId, scope]);
  return rows.map((r) => ({ id: String(r.id), name: r.name, query: r.query }));
}

export type SaveResult = "saved" | "empty" | "name" | "full";

/** Saves the view under a name; the same name again replaces it. A view with no filter is not worth a name. */
export async function saveFilter(userId: string, scope: FilterScope, nameRaw: string, rawQuery: string): Promise<SaveResult> {
  const name = nameRaw.trim().replace(/\s+/g, " ").slice(0, 40);
  if (!name) return "name";
  const query = cleanQuery(scope, rawQuery);
  if (!query) return "empty";
  const db = await getDb();
  const have = await db.query<{ n: number; same: number }>(
    "select count(*)::int as n, count(*) filter (where lower(name) = lower($3))::int as same from saved_filters where user_id = $1 and scope = $2",
    [userId, scope, name],
  );
  if (have.rows[0].n >= MAX_VIEWS && have.rows[0].same === 0) return "full";
  await db.query("delete from saved_filters where user_id = $1 and scope = $2 and lower(name) = lower($3)", [userId, scope, name]);
  await db.query("insert into saved_filters (user_id, scope, name, query) values ($1, $2, $3, $4)", [userId, scope, name, query]);
  return "saved";
}

/** Removes one of the caller's own views. Someone else's id does nothing. */
export async function deleteFilter(userId: string, id: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return;
  const db = await getDb();
  await db.query("delete from saved_filters where id = $1 and user_id = $2", [id, userId]);
}
