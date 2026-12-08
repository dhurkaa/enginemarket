import { requirePermission } from "@/lib/auth";
import { listLeads, LEAD_STATUSES } from "@/lib/leads/service";
import { LEAD_KINDS } from "@/lib/validation";
import { formatDateTime } from "@/lib/format";
import { NotifyChip } from "../notify-chip";

export const metadata = { title: "Enquiries" };

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export default async function LeadsPage({ searchParams }: Props) {
  await requirePermission("leads.read");
  const sp = await searchParams;
  const page = await listLeads({ status: sp.status, kind: sp.kind, q: sp.q?.slice(0, 80), page: Number(sp.page) || 1 });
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
      <form className="admin-card flex flex-wrap items-end gap-3" method="get">
        <div className="field">
          <label htmlFor="q">Search</label>
          <input id="q" name="q" className="input" defaultValue={sp.q ?? ""} placeholder="Name, email, reference, engine code" style={{ minWidth: 260 }} />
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
        <button className="btn" type="submit">
          Filter
        </button>
        <a className="btn btn--secondary" href="/admin/leads">
          Reset
        </a>
      </form>
      <div className="admin-card table-scroll" style={{ padding: 0 }}>
        {page.items.length === 0 ? (
          <p className="muted" style={{ padding: 22 }}>
            No enquiries match.
          </p>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>Received</th>
                <th>Ref</th>
                <th>Type</th>
                <th>From</th>
                <th>Customer</th>
                <th>Listing</th>
                <th>Status</th>
                <th>Email</th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((l) => (
                <tr key={l.id}>
                  <td className="tnum" style={{ whiteSpace: "nowrap" }}>
                    {formatDateTime(l.createdAt)}
                  </td>
                  <td className="mono">
                    <a className="link" href={`/admin/leads/${l.id}`}>
                      {l.ref}
                    </a>
                  </td>
                  <td>{l.kind}</td>
                  <td>
                    {l.name}
                    <span className="block muted" style={{ fontSize: "0.8125rem" }}>
                      {l.email}
                    </span>
                  </td>
                  <td>{l.customerType ?? "—"}</td>
                  <td className="mono">{l.engineCode ?? "—"}</td>
                  <td>
                    <span className="chip chip--plain">{l.status}</span>
                  </td>
                  <td>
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

