import { requireAdmin } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { getDb } from "@/lib/db";
import { mailerMode, salesInbox } from "@/lib/mailer";
import { leadCounts, listLeads } from "@/lib/leads/service";
import { reviewCounts } from "@/lib/reviews/service";
import { site } from "@/config/site";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Overview" };

export default async function AdminHome({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const user = await requireAdmin();
  const db = await getDb();
  const attention = can(user.role, "orders.read") ? (await db.query<{ n: number }>("select count(*)::int as n from orders where cardinality(attention) > 0")).rows[0].n : 0;
  const [counts, recent, inv, reviews] = await Promise.all([
    leadCounts(),
    listLeads({}),
    db.query<{ publication: string; n: number; flagged: number }>(
      "select publication, count(*)::int as n, count(*) filter (where jsonb_array_length(review_flags) > 0)::int as flagged from engines group by publication",
    ),
    reviewCounts(),
  ]);
  const byPub = Object.fromEntries(inv.rows.map((r) => [r.publication, r]));
  const flagged = inv.rows.reduce((s, r) => s + r.flagged, 0);
  const mode = mailerMode();
  return (
    <div className="grid gap-8">
      <div className="admin-head">
        <div>
          <p className="label">Overview</p>
          <h1 className="h2">Today at {site.name}</h1>
        </div>
        <a className="btn" href="/admin/inventory/new">
          Add a listing
        </a>
      </div>

      {sp.denied && (
        <p className="notice notice--alert" role="alert">
          <span style={{ gridColumn: "1 / -1" }}>
            Your role does not allow that ({sp.denied}). Ask an owner if you need it.
          </span>
        </p>
      )}
      {attention > 0 && (
        <p className="notice notice--warn" role="status">
          <span style={{ gridColumn: "1 / -1" }}>
            <strong>
              {attention} order{attention === 1 ? "" : "s"} need{attention === 1 ? "s" : ""} attention
            </strong>{" "}
            (money received late or twice, or a refund that did not go through).{" "}
            <a className="link" href="/admin/orders?attention=1">
              Open
            </a>
          </span>
        </p>
      )}

      {(mode === "console" || !salesInbox()) && (
        <div className="notice notice--warn" role="status">
          <span style={{ gridColumn: "1 / -1" }}>
            <strong>Email is not configured.</strong> Enquiries are saved here, but no email reaches the business or the customer
            {mode === "console" ? " (no RESEND_API_KEY or SMTP_HOST)" : ""}
            {!salesInbox() ? " (no MAIL_TO)" : ""}. See README, “Email”.
          </span>
        </div>
      )}

      <section className="grid gap-3">
        <h2 className="label">Enquiries by status</h2>
        <div className="status-grid">
          {(["new", "contacted", "quoted", "negotiating", "won", "lost"] as const).map((s) => (
            <a key={s} href={`/admin/leads?status=${s}`}>
              <span className="label">{s}</span>
              <b className="tnum">{counts[s] ?? 0}</b>
            </a>
          ))}
        </div>
      </section>

      <section className="grid gap-3">
        <h2 className="label">Inventory</h2>
        <div className="status-grid">
          {(["published", "review", "draft", "archived"] as const).map((p) => (
            <a key={p} href={`/admin/inventory?publication=${p}`}>
              <span className="label">{p}</span>
              <b className="tnum">{byPub[p]?.n ?? 0}</b>
            </a>
          ))}
          <a href="/admin/inventory?flagged=1">
            <span className="label">Needs review</span>
            <b className="tnum">{flagged}</b>
          </a>
        </div>
      </section>

      <section className="grid gap-3">
        <h2 className="label">Buyer reviews</h2>
        <div className="status-grid">
          <a href="/admin/reviews?status=pending">
            <span className="label">to check</span>
            <b className="tnum">{reviews.pending ?? 0}</b>
          </a>
          <a href="/admin/reviews?status=published">
            <span className="label">published</span>
            <b className="tnum">{reviews.published ?? 0}</b>
          </a>
        </div>
      </section>

      <section className="admin-card">
        <div className="flex items-center justify-between gap-4" style={{ marginBottom: 12 }}>
          <h2 className="h4">Latest enquiries</h2>
          <a className="link" href="/admin/leads">
            All enquiries
          </a>
        </div>
        {recent.items.length === 0 ? (
          <p className="muted">No enquiries yet. Every form on the site lands here.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Received</th>
                  <th>Type</th>
                  <th>From</th>
                  <th>Listing</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {recent.items.slice(0, 8).map((l) => (
                  <tr key={l.id}>
                    <td className="tnum">{formatDateTime(l.createdAt)}</td>
                    <td>{l.kind}</td>
                    <td>
                      <a className="link" href={`/admin/leads/${l.id}`}>
                        {l.name}
                      </a>
                    </td>
                    <td className="mono">{l.engineCode ?? "—"}</td>
                    <td>
                      <span className="chip chip--plain">{l.status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="admin-card prose-sm grid gap-1">
        <h2 className="h4">Switches</h2>
        <p>
          Binding reservations: <b>{site.features.reservations ? "on" : "off"}</b> (RESERVATIONS_ENABLED). Even when on, a hold is offered only on listings marked reservable, available and with a
          verified price.
        </p>
        <p>
          Condition grades shown publicly: <b>{site.features.gradesConfirmed ? "yes" : "no"}</b> (GRADES_CONFIRMED).
        </p>
        <p>
          Email: <b>{mode}</b>
          {salesInbox() ? ` → ${salesInbox()}` : ""}.
        </p>
      </section>
    </div>
  );
}
