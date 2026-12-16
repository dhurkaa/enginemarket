import { requirePermission } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { getDb } from "@/lib/db";
import { formatEur } from "@/lib/format";
import { listSuppliers } from "@/lib/inventory/pricing";
import { saveSupplierAction } from "../../../pricing-actions";

export const metadata = { title: "Suppliers" };

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export default async function SuppliersPage({ searchParams }: Props) {
  const user = await requirePermission("inventory.read");
  const mayEdit = can(user.role, "inventory.write");
  const sp = await searchParams;
  const suppliers = await listSuppliers();
  const db = await getDb();
  const { rows: stats } = await db.query<{ supplier_id: number; offers: number; pending: number; min_cents: number | null; preferred: number }>(
    `select s.id as supplier_id,
            coalesce(o.offers, 0) as offers, coalesce(o.pending, 0) as pending, o.min_cents,
            (select count(*)::int from engines e where e.preferred_supplier_id = s.id) as preferred
       from suppliers s
       left join (select supplier_id, count(*)::int as offers, count(*) filter (where status = 'pending_review')::int as pending, min(cost_cents)::int as min_cents
                    from supplier_offers group by supplier_id) o on o.supplier_id = s.id`,
  );
  const stat = new Map(stats.map((s) => [Number(s.supplier_id), s]));

  return (
    <div className="grid gap-6">
      <div className="admin-head">
        <div>
          <p className="label">
            <a className="link" href="/admin/pricing">
              Pricing
            </a>{" "}
            / Suppliers
          </p>
          <h1 className="h2">
            {suppliers.length} supplier{suppliers.length === 1 ? "" : "s"}
          </h1>
          <p className="muted prose-sm">
            Who we buy from, and their price lists as offers per listing. Everything here is private. A cheaper supplier never replaces a public starting price on its own: you
            choose, per listing or in bulk, under Pricing.
          </p>
        </div>
        <a className="btn btn--secondary" href="/admin/pricing/import">
          Import a price list
        </a>
      </div>

      {sp.saved && (
        <p className="notice notice--ok" role="status">
          <span style={{ gridColumn: "1 / -1" }}>Saved.</span>
        </p>
      )}
      {sp.error && (
        <p className="notice notice--warn" role="alert">
          <span style={{ gridColumn: "1 / -1" }}>{sp.error}</span>
        </p>
      )}

      {suppliers.length > 0 && (
        <div className="admin-card table-scroll" style={{ padding: 0 }}>
          <table className="data-table data-table--stack">
            <thead>
              <tr>
                <th scope="col">Supplier</th>
                <th scope="col">Contact</th>
                <th scope="col" className="num">
                  Offers
                </th>
                <th scope="col" className="num">
                  Awaiting review
                </th>
                <th scope="col" className="num">
                  Lowest offer
                </th>
                <th scope="col" className="num">
                  Preferred on
                </th>
                <th scope="col">Notes</th>
              </tr>
            </thead>
            <tbody>
              {suppliers.map((s) => {
                const st = stat.get(s.id);
                return (
                  <tr key={s.id}>
                    <td data-label="Supplier">
                      {s.name}
                      {!s.active && (
                        <span className="chip chip--muted" style={{ marginLeft: 6 }}>
                          inactive
                        </span>
                      )}
                    </td>
                    <td data-label="Contact" className="prose-sm">
                      {s.contact ?? "—"}
                    </td>
                    <td data-label="Offers" className="tnum num">
                      <a className="link" href={`/admin/pricing/offers?supplier=${s.id}`}>
                        {st?.offers ?? 0}
                      </a>
                    </td>
                    <td data-label="Awaiting review" className="tnum num">
                      {st?.pending ?? 0}
                    </td>
                    <td data-label="Lowest offer" className="tnum num">
                      {st?.min_cents != null ? formatEur(Number(st.min_cents) / 100) : "—"}
                    </td>
                    <td data-label="Preferred on" className="tnum num">
                      {st?.preferred ?? 0} listing{(st?.preferred ?? 0) === 1 ? "" : "s"}
                    </td>
                    <td data-label="Notes" className="prose-sm">
                      {s.notes ?? "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {mayEdit && (
        <section className="admin-card grid gap-4">
          <h2 className="h4">Add or change a supplier</h2>
          <form action={saveSupplierAction} className="grid gap-3">
            <div className="field">
              <label htmlFor="supplier_id">Supplier</label>
              <select id="supplier_id" name="supplier_id" className="select">
                <option value="">New supplier</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <p className="field__hint">Choosing an existing supplier overwrites its details with the fields below.</p>
            </div>
            <div className="field">
              <label htmlFor="sup-name">Name</label>
              <input id="sup-name" name="name" className="input" required maxLength={200} />
            </div>
            <div className="field">
              <label htmlFor="sup-contact">Contact</label>
              <input id="sup-contact" name="contact" className="input" maxLength={300} placeholder="Name, email, phone" />
            </div>
            <div className="field">
              <label htmlFor="sup-notes">Internal notes</label>
              <textarea id="sup-notes" name="notes" className="input" rows={2} maxLength={2000} />
            </div>
            <label className="check">
              <input type="checkbox" name="active" defaultChecked />
              <span>Active (shown when choosing a preferred supplier)</span>
            </label>
            <div>
              <button className="btn" type="submit">
                Save supplier
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
