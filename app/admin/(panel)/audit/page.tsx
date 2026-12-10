import { requirePermission } from "@/lib/auth";
import { auditDetails, auditFacets, auditLink, listAudit, type AuditFilter } from "@/lib/admin/audit";
import { actorWords } from "@/lib/admin/timeline";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Audit log" };
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

const PERIODS = [
  ["", "All time"],
  ["1", "Last 24 hours"],
  ["7", "Last 7 days"],
  ["30", "Last 30 days"],
  ["90", "Last 90 days"],
] as const;

export default async function AuditPage({ searchParams }: Props) {
  await requirePermission("audit.read");
  const sp = await searchParams;
  const facets = await auditFacets();
  const filter: AuditFilter = {
    actor: sp.actor && facets.actors.includes(sp.actor) ? sp.actor : undefined,
    action: sp.action && facets.groups.includes(sp.action) ? sp.action : undefined,
    entity: sp.entity && facets.entities.includes(sp.entity) ? sp.entity : undefined,
    q: sp.q?.trim().slice(0, 60) || undefined,
    days: PERIODS.some(([v]) => v === sp.days) ? Number(sp.days) : undefined,
  };
  const page = await listAudit(filter, Number(sp.page) || 1);
  const filtered = Boolean(filter.actor || filter.action || filter.entity || filter.q || filter.days);
  const link = (pageNo: number) => {
    const q = new URLSearchParams();
    for (const k of ["actor", "action", "entity", "q", "days"] as const) if (sp[k]) q.set(k, sp[k]!);
    if (pageNo > 1) q.set("page", String(pageNo));
    const s = q.toString();
    return s ? `/admin/audit?${s}` : "/admin/audit";
  };

  return (
    <div className="grid gap-6">
      <div className="admin-head">
        <div>
          <p className="label">Audit log</p>
          <h1 className="h2">
            {page.total} entr{page.total === 1 ? "y" : "ies"}
            {filtered ? " match" : ""}
          </h1>
        </div>
      </div>
      <p className="muted prose-sm" style={{ maxWidth: "70ch" }}>
        Who changed what, and when: every change made in the admin, every sign-in and every export. Entries are written by the shop itself and cannot be edited or removed here.
      </p>

      <form className="admin-card flex flex-wrap items-end gap-3" method="get">
        <div className="field">
          <label htmlFor="actor">Who</label>
          <select id="actor" name="actor" className="select" defaultValue={filter.actor ?? ""}>
            <option value="">Anyone</option>
            {facets.actors.map((a) => (
              <option key={a} value={a}>
                {actorWords(a) ?? a}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="action">What</label>
          <select id="action" name="action" className="select" defaultValue={filter.action ?? ""}>
            <option value="">Anything</option>
            {facets.groups.map((g) => (
              <option key={g} value={g}>
                {g.slice(0, -1)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="entity">About</label>
          <select id="entity" name="entity" className="select" defaultValue={filter.entity ?? ""}>
            <option value="">Any record</option>
            {facets.entities.map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="days">When</label>
          <select id="days" name="days" className="select" defaultValue={sp.days ?? ""}>
            {PERIODS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="q">Record id</label>
          <input id="q" name="q" className="input" defaultValue={sp.q ?? ""} placeholder="em-0001 or part of an id" />
        </div>
        <button className="btn" type="submit">
          Filter
        </button>
        {filtered && (
          <a className="btn btn--secondary" href="/admin/audit">
            Clear filters
          </a>
        )}
      </form>

      {page.items.length === 0 ? (
        <div className="admin-card grid gap-2">
          <p>
            <strong>{filtered ? "No entry matches these filters." : "The log is empty."}</strong>
          </p>
          <p className="muted prose-sm">{filtered ? "Change or clear the filters above." : "Entries appear as soon as someone signs in or changes something."}</p>
        </div>
      ) : (
        <div className="admin-card table-scroll" style={{ padding: 0 }}>
          <table className="data-table data-table--stack">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Who</th>
                <th scope="col">What</th>
                <th scope="col">About</th>
                <th scope="col">Details</th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((r) => {
                const href = auditLink(r);
                const details = auditDetails(r.data);
                return (
                  <tr key={r.id}>
                    <td data-label="When" className="tnum" style={{ whiteSpace: "nowrap" }}>
                      {formatDateTime(r.at)}
                    </td>
                    <td data-label="Who">{actorWords(r.actor) ?? "the shop itself"}</td>
                    <td data-label="What" className="mono">
                      {r.action}
                    </td>
                    <td data-label="About">
                      {r.entity}
                      {r.entityId && (
                        <>
                          {" "}
                          {href ? (
                            <a className="link mono" href={href}>
                              {r.entityId.length > 14 ? `${r.entityId.slice(0, 8)}…` : r.entityId}
                            </a>
                          ) : (
                            <span className="mono">{r.entityId.length > 14 ? `${r.entityId.slice(0, 8)}…` : r.entityId}</span>
                          )}
                        </>
                      )}
                    </td>
                    <td data-label="Details" className="prose-sm audit-details">
                      {details.length === 0 ? <span className="muted">—</span> : details.map((d, i) => <span key={i}>{d}</span>)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {page.pages > 1 && (
        <nav className="list-pager" aria-label="Pages">
          {page.page > 1 ? (
            <a className="btn btn--secondary btn--sm" href={link(page.page - 1)} rel="prev">
              Newer
            </a>
          ) : (
            <span />
          )}
          <span className="tnum">
            Page {page.page} of {page.pages}
          </span>
          {page.page < page.pages ? (
            <a className="btn btn--secondary btn--sm" href={link(page.page + 1)} rel="next">
              Older
            </a>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  );
}
