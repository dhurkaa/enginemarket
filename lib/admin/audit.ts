import "server-only";
import { getDb } from "@/lib/db";

// Reading the audit log. Every change made in the admin (and every sign-in) is written there by the code
// that makes it; this only reads. Nothing here can change or remove an entry.

export interface AuditRow {
  id: number;
  actor: string;
  action: string;
  entity: string;
  entityId: string | null;
  data: Record<string, unknown>;
  at: string;
}

export interface AuditFilter {
  actor?: string;
  /** An exact action ("order.paid") or a group with a dot at the end ("order."). */
  action?: string;
  entity?: string;
  /** Text looked for in the record's id. */
  q?: string;
  /** Days back from now; 0 or missing means everything. */
  days?: number;
}

export const AUDIT_PAGE_SIZE = 50;

const toRow = (r: Record<string, unknown>): AuditRow => ({
  id: Number(r.id),
  actor: String(r.actor),
  action: String(r.action),
  entity: String(r.entity),
  entityId: r.entity_id == null ? null : String(r.entity_id),
  data: (typeof r.data === "string" ? JSON.parse(r.data) : r.data) as Record<string, unknown>,
  at: new Date(r.at as string).toISOString(),
});

/** Text for a LIKE pattern with its wildcards made literal. */
const literal = (s: string) => s.replace(/[%_\\]/g, (c) => "\\" + c);

function where(f: AuditFilter, params: unknown[]): string {
  const w: string[] = ["true"];
  if (f.actor) {
    params.push(f.actor);
    w.push("actor = $" + params.length);
  }
  if (f.action) {
    if (f.action.endsWith(".")) {
      params.push(literal(f.action) + "%");
      w.push("action like $" + params.length);
    } else {
      params.push(f.action);
      w.push("action = $" + params.length);
    }
  }
  if (f.entity) {
    params.push(f.entity);
    w.push("entity = $" + params.length);
  }
  if (f.q) {
    params.push("%" + literal(f.q.toLowerCase()) + "%");
    w.push("lower(coalesce(entity_id, '')) like $" + params.length);
  }
  if (f.days && f.days > 0) {
    params.push(Math.min(Math.floor(f.days), 3650));
    w.push("at > now() - make_interval(days => $" + params.length + ")");
  }
  return w.join(" and ");
}

export async function listAudit(f: AuditFilter = {}, pageWanted = 1) {
  const db = await getDb();
  const params: unknown[] = [];
  const cond = where(f, params);
  const total = (await db.query<{ n: number }>("select count(*)::int as n from audit_log where " + cond, [...params])).rows[0].n;
  const pages = Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE));
  const page = Math.min(Math.max(1, Math.floor(pageWanted) || 1), pages);
  params.push(AUDIT_PAGE_SIZE, (page - 1) * AUDIT_PAGE_SIZE);
  const { rows } = await db.query<Record<string, unknown>>(
    "select id, actor, action, entity, entity_id, data, at from audit_log where " + cond + " order by id desc limit $" + (params.length - 1) + " offset $" + params.length,
    params,
  );
  return { items: rows.map(toRow), total, page, pages };
}

/** Who and what appear in the log, for the viewer's filters. */
export async function auditFacets(): Promise<{ actors: string[]; entities: string[]; groups: string[] }> {
  const db = await getDb();
  const [actors, entities, groups] = await Promise.all([
    db.query<{ v: string }>("select actor as v from audit_log group by actor order by count(*) desc limit 40"),
    db.query<{ v: string }>("select entity as v from audit_log group by entity order by 1"),
    db.query<{ v: string }>("select split_part(action, '.', 1) || '.' as v from audit_log group by 1 order by 1"),
  ]);
  return { actors: actors.rows.map((r) => r.v), entities: entities.rows.map((r) => r.v), groups: groups.rows.map((r) => r.v) };
}

/** The audit entries about one record, oldest first: read into that record's timeline. */
export async function auditFor(entity: string, id: string): Promise<AuditRow[]> {
  const db = await getDb();
  const { rows } = await db.query<Record<string, unknown>>(
    "select id, actor, action, entity, entity_id, data, at from audit_log where entity = $1 and entity_id = $2 order by id",
    [entity, id],
  );
  return rows.map(toRow);
}

/**
 * The page in the admin that shows the record an entry is about, or null when there is none to show
 * (a deleted listing still has entries; a sign-in has no record).
 */
export function auditLink(r: Pick<AuditRow, "entity" | "entityId">): string | null {
  if (!r.entityId) return null;
  if (r.entity === "order" && /^[0-9a-f-]{36}$/.test(r.entityId)) return "/admin/orders/" + r.entityId;
  if (r.entity === "lead" && /^[0-9a-f-]{36}$/.test(r.entityId)) return "/admin/leads/" + r.entityId;
  if (r.entity === "engine" && /^em-\d{4,9}$/.test(r.entityId)) return "/admin/inventory/" + r.entityId;
  return null;
}

/** An entry's details as short "name: value" pieces; nested values are shown as compact JSON. */
export function auditDetails(data: Record<string, unknown>): string[] {
  return Object.entries(data)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([k, v]) => (k + ": " + (typeof v === "object" ? JSON.stringify(v) : String(v))).slice(0, 300));
}
