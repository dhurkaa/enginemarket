import { requirePermission } from "@/lib/auth";
import { listLeads, LEAD_STATUSES } from "@/lib/leads/service";
import { LEAD_KINDS } from "@/lib/validation";
import { formatDateTime } from "@/lib/format";
import { cleanQuery, listSavedFilters } from "@/lib/admin/saved-filters";
import { listStaff, staffLabel } from "@/lib/admin/team";
import { NotifyChip } from "../notify-chip";
import { AssignedFilter, SavedViews } from "../team-ui";

export const metadata = { title: "Enquiries" };

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export default async function LeadsPage({ searchParams }: Props) {
  const user = await requirePermission("leads.read");
  const sp = await searchParams;
  const assigned = sp.assigned === "me" ? user.id : sp.assigned;
  const [page, staff, views] = await Promise.all([
    listLeads({ status: sp.status, kind: sp.kind, q: sp.q?.slice(0, 80), page: Number(sp.page) || 1, assigned }),
    listStaff(),
    listSavedFilters(user.id, "leads"),
  ]);
  const query = cleanQuery("leads", new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string")).toString());
  const who = (id: string | null) => {
    const s = staff.find((x) => x.id === id);
    return s ? staffLabel(s) : null;
  };
  const qs = (p: Record<string, string | undefined>) => {
    const u = new URLSearchParams(Object.entries({ ...sp, ...p }).filter(([, v]) => v) as [string, string][]);
    return `/admin/leads?${u.toString()}`;
  };
  return (
    <div className="grid gap-6">
      <div className="admin-head">
        <div>
          <p className="label">Enquiries</p>
          <h1 className="h2">
            {page.total} {sp.status ?? "open"} enquir{page.total === 1 ? "y" : "ies"}
          </h1>
        </div>
      </div>
      <SavedViews scope="leads" query={query} views={views} flash={sp.view} />
      <form className="admin-card flex flex-wrap items-end gap-3" method="get">
        <div className="field">
          <label htmlFor="q">Search</label>
          <input id="q" name="q" className="input" defaultValue={sp.q ?? ""} placeholder="Name, email, reference, engine code" />
        </div>
        <div className="field">
          <label htmlFor="status">Status</label>
          <select id="status" name="status" className="select" defaultValue={sp.status ?? ""}>
            <option value="">All except spam</option>
            {LEAD_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="kind">Type</label>
          <select id="kind" name="kind" className="select" defaultValue={sp.kind ?? ""}>
            <option value="">All types</option>
            {LEAD_KINDS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </div>
        <AssignedFilter value={sp.assigned ?? ""} staff={staff} />
        <button className="btn" type="submit">
          Filter
        </button>
        <a className="btn btn--secondary" href="/admin/leads">
          Clear filters
        </a>
      </form>
      <div className="admin-card table-scroll" style={{ padding: 0 }}>
        {page.items.length === 0 ? (
          <div className="grid gap-2" style={{ padding: 22 }}>
            <p>
              <strong>{query ? "No enquiry matches these filters." : "No open enquiries."}</strong>
            </p>
            <p className="muted prose-sm">
              {query ? "Change or clear the filters above." : "Quote requests, questions and sourcing requests from the site appear here as they arrive."}
            </p>
          </div>
        ) : (
          <table className="data-table data-table--stack">
            <thead>
              <tr>
                <th scope="col">Received</th>
                <th scope="col">Ref</th>
                <th scope="col">Type</th>
                <th scope="col">From</th>
                <th scope="col">Customer</th>
                <th scope="col">Listing</th>
                <th scope="col">Status</th>
                <th scope="col">Assigned to</th>
                <th scope="col">Email</th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((l) => (
                <tr key={l.id}>
                  <td data-label="Received" className="tnum" style={{ whiteSpace: "nowrap" }}>
                    {formatDateTime(l.createdAt)}
                  </td>
                  <td data-label="Ref" className="mono">
                    <a className="link" href={`/admin/leads/${l.id}`}>
                      {l.ref}
                    </a>
                  </td>
                  <td data-label="Type">{l.kind}</td>
                  <td data-label="From">
                    {l.name}
                    <span className="block muted" style={{ fontSize: "0.8125rem" }}>
                      {l.email}
                    </span>
                  </td>
                  <td data-label="Customer">{l.customerType ?? "—"}</td>
                  <td data-label="Listing" className="mono">
                    {l.engineCode ?? "—"}
                  </td>
                  <td data-label="Status">
                    <span className="chip chip--plain">{l.status}</span>
                  </td>
                  <td data-label="Assigned to">{who(l.assignedTo) ?? <span className="muted">nobody</span>}</td>
                  <td data-label="Email">
                    <NotifyChip n={l.notify?.business} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {page.pages > 1 && (
        <nav className="pager" aria-label="Pages">
          {Array.from({ length: page.pages }, (_, i) => i + 1).map((n) => (
            <a key={n} href={qs({ page: String(n) })} aria-current={n === page.page ? "page" : undefined}>
              {n}
            </a>
          ))}
        </nav>
      )}
    </div>
  );
}
