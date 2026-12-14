import { requireAdmin } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { getDb } from "@/lib/db";
import { mailerMode, salesInbox } from "@/lib/mailer";
import { cardProvider } from "@/lib/payments";
import { listLeads } from "@/lib/leads/service";
import { getOverview, getQueue, PERIODS, type Period } from "@/lib/admin/overview";
import { durationWords, getFigures, WEEKS, WINDOW_DAYS } from "@/lib/admin/figures";
import { Columns, GroupBars } from "./charts";
import { outboxCounts } from "@/lib/outbox";
import { site } from "@/config/site";
import { formatDateTime, formatEur } from "@/lib/format";
import { formatCents, remainingCents } from "@/lib/orders/pricing";

export const metadata = { title: "Overview" };

type Props = { searchParams: Promise<Record<string, string | undefined>> };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export default async function AdminHome({ searchParams }: Props) {
  const sp = await searchParams;
  const user = await requireAdmin();
  const may = (p: Parameters<typeof can>[1]) => can(user.role, p);
  const days: Period = (PERIODS as readonly number[]).includes(Number(sp.days)) ? (Number(sp.days) as Period) : 30;
  const db = await getDb();
  const [q, o, recent, inv] = await Promise.all([
    getQueue(),
    getOverview(days),
    may("leads.read") ? listLeads({}) : Promise.resolve({ items: [] as Awaited<ReturnType<typeof listLeads>>["items"] }),
    db.query<{ publication: string; n: number }>("select publication, count(*)::int as n from engines group by publication"),
  ]);
  const byPub = Object.fromEntries(inv.rows.map((r) => [r.publication, r.n]));
  const figures = may("reports.read") ? await getFigures() : null;
  const weekName = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
  const weekShort = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
  const euros = (cents: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(cents / 100);
  const eurosShort = (cents: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR", notation: "compact", maximumFractionDigits: 1 }).format(cents / 100);
  const mail = await outboxCounts();
  const mode = mailerMode();
  const card = cardProvider();

  // What is waiting for a person, most pressing first. Rows with nothing waiting are left out.
  const queue = [
    {
      show: may("orders.read"),
      n: q.attention,
      label: "Money needs a decision",
      hint: "Paid late, paid twice, or a refund that did not go through",
      href: "/admin/orders?attention=1",
      urgent: true,
    },
    {
      show: may("orders.manage"),
      n: q.toConfirm,
      label: plural(q.toConfirm, "order to confirm", "orders to confirm"),
      hint: "Check the fit and price the delivery; the customer pays after that",
      href: "/admin/orders?status=pending_confirmation",
    },
    {
      show: may("payments.record"),
      n: q.transfers,
      label: plural(q.transfers, "bank transfer to watch for", "bank transfers to watch for"),
      hint: "Record each one when the money is on the account",
      href: "/admin/orders?status=awaiting_payment",
    },
    {
      show: may("orders.fulfil"),
      n: q.toShip,
      label: plural(q.toShip, "paid order to ship", "paid orders to ship"),
      hint: "Hand to the carrier and enter the tracking number",
      href: "/admin/orders?status=paid",
    },
    { show: may("leads.read"), n: q.newLeads, label: plural(q.newLeads, "new enquiry", "new enquiries"), hint: "Not answered yet", href: "/admin/leads?status=new" },
    {
      show: may("reviews.moderate"),
      n: q.reviews,
      label: plural(q.reviews, "review to check", "reviews to check"),
      hint: "Publish, or hold back for one of the four stated reasons",
      href: "/admin/reviews?status=pending",
    },
    {
      show: may("inventory.read"),
      n: q.flagged,
      label: plural(q.flagged, "listing with open questions", "listings with open questions"),
      hint: "Values to confirm with the supplier or the catalogue",
      href: "/admin/inventory?flagged=1",
    },
  ].filter((r) => r.show && r.n > 0);

  const net = remainingCents(o.now.received, o.now.refunded);
  const netBefore = remainingCents(o.before.received, o.before.refunded);
  const kpis = [
    { label: "Received", value: formatCents(o.now.received), before: formatCents(o.before.received) },
    { label: "Refunded", value: formatCents(o.now.refunded), before: formatCents(o.before.refunded) },
    { label: "Net", value: formatCents(net), before: formatCents(netBefore) },
    { label: "Orders paid", value: String(o.now.ordersPaid), before: String(o.before.ordersPaid) },
    { label: "Orders placed", value: String(o.now.ordersPlaced), before: String(o.before.ordersPlaced) },
    { label: "Enquiries", value: String(o.now.enquiries), before: String(o.before.enquiries) },
  ];
  const peak = Math.max(1, ...o.series.map((d) => d.orders + d.enquiries));
  const totalActivity = o.series.reduce((n, d) => n + d.orders + d.enquiries, 0);

  return (
    <div className="overview grid gap-8">
      <div className="admin-head">
        <div>
          <p className="label">Overview</p>
          <h1 className="h2">Today at {site.name}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="seg" role="group" aria-label="Period">
            {PERIODS.map((p) => (
              <a key={p} href={p === 30 ? "/admin" : `/admin?days=${p}`} aria-current={p === days ? "true" : undefined}>
                {p} days
              </a>
            ))}
          </div>
          {may("inventory.write") && (
            <a className="btn" href="/admin/inventory/new">
              Add a listing
            </a>
          )}
        </div>
      </div>

      {(figures || may("inventory.read") || may("settings.read")) && (
        <nav className="overview-index" aria-label="Overview sections">
          <a href="#queue-h">Work queue</a>
          {figures && <a href="#money-h">Sales</a>}
          {figures && <a href="#figures-h">Trends</a>}
          {may("inventory.read") && <a href="#stock-h">Stock</a>}
          {may("settings.read") && <a href="#system-h">System</a>}
        </nav>
      )}
      {sp.denied && (
        <p className="notice notice--alert" role="alert">
          <span style={{ gridColumn: "1 / -1" }}>Your role does not allow that ({sp.denied}). Ask an owner if you need it.</span>
        </p>
      )}
      {(mode === "console" || !salesInbox()) && (
        <div className="notice notice--warn" role="status">
          <span style={{ gridColumn: "1 / -1" }}>
            <strong>Email is not configured.</strong> Enquiries and orders are saved here, but no email reaches the business or the customer
            {mode === "console" ? " (no RESEND_API_KEY or SMTP_HOST)" : ""}
            {!salesInbox() ? " (no MAIL_TO)" : ""}. See README, “Email”.
          </span>
        </div>
      )}

      <section aria-labelledby="queue-h" className="grid gap-3">
        <h2 id="queue-h" className="label">
          Waiting for you
        </h2>
        {queue.length === 0 ? (
          <p className="queue-empty">Nothing is waiting. New orders, enquiries and reviews appear here as they arrive.</p>
        ) : (
          <ul className="queue">
            {queue.map((r) => (
              <li key={r.href}>
                <a href={r.href} data-urgent={r.urgent || undefined}>
                  <b className="tnum">{r.n}</b>
                  <span className="queue__label">{sentence(r.label.replace(/^\d+ /, ""))}</span>
                  <span className="queue__hint">{r.hint}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      {may("reports.read") && (
        <section aria-labelledby="money-h" className="grid gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="money-h" className="label">
              Last {days} days
            </h2>
            <p className="muted" style={{ fontSize: "0.8125rem" }}>
              Compared with the {days} days before. Awaiting payment now: <b className="tnum">{formatCents(o.openValue)}</b>
            </p>
          </div>
          <dl className="kpis">
            {kpis.map((k) => (
              <div key={k.label}>
                <dt className="label">{k.label}</dt>
                <dd className="tnum">{k.value}</dd>
                <dd className="kpis__before">before: {k.before}</dd>
              </div>
            ))}
          </dl>
          <figure className="admin-card activity">
            <figcaption>
              <span className="h4">Orders and enquiries per day</span>
              <span className="activity__key">
                <i data-k="orders" /> orders <i data-k="enquiries" /> enquiries
              </span>
            </figcaption>
            {totalActivity === 0 ? (
              <p className="muted">No orders or enquiries in this period.</p>
            ) : (
              <div className="bars" role="img" aria-label={`${o.now.ordersPlaced} orders and ${o.now.enquiries} enquiries in the last ${days} days. The busiest day had ${peak}.`}>
                {o.series.map((d) => (
                  <span key={d.day} title={`${d.day}: ${plural(d.orders, "order", "orders")}, ${plural(d.enquiries, "enquiry", "enquiries")}`}>
                    <i data-k="enquiries" style={{ height: `${(d.enquiries / peak) * 100}%` }} />
                    <i data-k="orders" style={{ height: `${(d.orders / peak) * 100}%` }} />
                  </span>
                ))}
              </div>
            )}
            <div className="activity__axis tnum" aria-hidden="true">
              <span>{o.series[0]?.day}</span>
              <span>{o.series[o.series.length - 1]?.day}</span>
            </div>
          </figure>
          {o.byCountry.length > 0 && (
            <div className="admin-card">
              <h3 className="h4" style={{ marginBottom: 12 }}>
                Paid orders by delivery country
              </h3>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Country</th>
                    <th>Orders</th>
                    <th>Total incl. VAT</th>
                  </tr>
                </thead>
                <tbody>
                  {o.byCountry.map((c) => (
                    <tr key={c.country}>
                      <td className="mono">{c.country}</td>
                      <td className="tnum">{c.orders}</td>
                      <td className="tnum">{formatCents(c.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {figures && (
        <section aria-labelledby="figures-h" className="grid gap-3" data-testid="figures">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="figures-h" className="label">
              Over time
            </h2>
            <p className="muted prose-sm">
              Weeks start on Monday (UTC). The last {WEEKS} weeks, this week included; rates and medians over the last {WINDOW_DAYS} days.
            </p>
          </div>
          <div className="figures">
            <div className="admin-card figure" data-figure="enquiries">
              <h3 className="h4">Enquiries per week</h3>
              <p className="figure__note">Every enquiry received, spam left out.</p>
              <Columns
                id="enquiries"
                whole
                unit="Enquiries"
                points={figures.weeks.map((w) => ({ label: weekShort(w.start), name: `Week of ${weekName(w.start)}`, value: w.enquiries }))}
                format={(v) => String(Math.round(v))}
              />
            </div>
            <div className="admin-card figure" data-figure="revenue">
              <h3 className="h4">Money received per week</h3>
              <p className="figure__note">Payments received minus refunds made in the week, incl. VAT.</p>
              <Columns
                id="revenue"
                unit="Received, net of refunds"
                points={figures.weeks.map((w) => ({ label: weekShort(w.start), name: `Week of ${weekName(w.start)}`, value: w.netCents }))}
                format={euros}
                tick={eurosShort}
              />
            </div>
            <div className="admin-card figure" data-figure="conversion">
              <h3 className="h4">Enquiries that led to an order</h3>
              <p className="figure__value">{figures.conversion.rate == null ? "—" : `${Math.round(figures.conversion.rate * 100)} %`}</p>
              <p className="figure__note">
                {figures.conversion.enquiries === 0
                  ? `No enquiries in the last ${WINDOW_DAYS} days, so there is no rate to show.`
                  : `${figures.conversion.converted} of ${figures.conversion.enquiries} enquiries in the last ${WINDOW_DAYS} days. Counted as leading to an order: marked “won”, or the same e-mail address placed an order afterwards.`}
              </p>
            </div>
            <div className="admin-card figure" data-figure="first-reply">
              <h3 className="h4">Time to first response</h3>
              <p className="figure__value">{figures.firstReply.medianHours == null ? "—" : durationWords(figures.firstReply.medianHours)}</p>
              <p className="figure__note">
                {figures.firstReply.answered === 0
                  ? `No enquiry of the last ${WINDOW_DAYS} days has been responded to yet.`
                  : `Median over ${figures.firstReply.answered} enquir${figures.firstReply.answered === 1 ? "y" : "ies"} of the last ${WINDOW_DAYS} days: from arrival until someone first moved it on from “new” (a reply sent from the enquiry does that).`}{" "}
                {figures.firstReply.waiting > 0 && (
                  <a className="link" href="/admin/leads?status=new">
                    {figures.firstReply.waiting} still waiting
                  </a>
                )}
              </p>
              {figures.firstReply.answered > 0 && <GroupBars rows={figures.firstReply.buckets} caption="Enquiries by time to first response" unit="enquiries" />}
            </div>
            <div className="admin-card figure" data-figure="stock-age">
              <h3 className="h4">Age of the stock on sale</h3>
              <p className="figure__value">{figures.stockAge.medianDays == null ? "—" : `${Math.round(figures.stockAge.medianDays)} days`}</p>
              <p className="figure__note">
                {figures.stockAge.listings === 0
                  ? "No listing is published and on sale."
                  : `Median time since publication of the ${figures.stockAge.listings} listing${figures.stockAge.listings === 1 ? "" : "s"} now on sale (published, not sold or reserved).`}
              </p>
              {figures.stockAge.listings > 0 && <GroupBars rows={figures.stockAge.buckets} caption="Listings on sale by time since publication" unit="listings" />}
            </div>
          </div>
        </section>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        {may("orders.read") && (
          <section className="admin-card" aria-labelledby="orders-h">
            <div className="flex items-center justify-between gap-4" style={{ marginBottom: 12 }}>
              <h2 id="orders-h" className="h4">
                Latest orders
              </h2>
              <a className="link" href="/admin/orders">
                All orders
              </a>
            </div>
            {o.latestOrders.length === 0 ? (
              <p className="muted">No orders yet. Listings can be ordered once they have a verified price and ordering is switched on in Settings.</p>
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Order</th>
                      <th>Customer</th>
                      <th>Total</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {o.latestOrders.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <a className="link mono" href={`/admin/orders/${r.id}`}>
                            {r.ref}
                          </a>
                          <br />
                          <span className="muted mono" style={{ fontSize: "0.75rem" }}>
                            {r.codes}
                          </span>
                        </td>
                        <td>{r.name}</td>
                        <td className="tnum">{r.total != null ? formatCents(r.total) : "to confirm"}</td>
                        <td>
                          <span className="chip chip--plain">{r.status.replace(/_/g, " ")}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {may("leads.read") && (
          <section className="admin-card" aria-labelledby="leads-h" style={{ marginTop: 0 }}>
            <div className="flex items-center justify-between gap-4" style={{ marginBottom: 12 }}>
              <h2 id="leads-h" className="h4">
                Latest enquiries
              </h2>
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
                      <th>From</th>
                      <th>About</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recent.items.slice(0, 6).map((l) => (
                      <tr key={l.id}>
                        <td className="tnum">{formatDateTime(l.createdAt)}</td>
                        <td>
                          <a className="link" href={`/admin/leads/${l.id}`}>
                            {l.name}
                          </a>
                        </td>
                        <td>
                          {l.kind}
                          {l.engineCode && <span className="mono"> · {l.engineCode}</span>}
                        </td>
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
        )}
      </div>

      {may("inventory.read") && (
        <section className="grid gap-3" aria-labelledby="stock-h">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="stock-h" className="label">
              Inventory
            </h2>
            <p className="muted" style={{ fontSize: "0.8125rem" }}>
              {o.listedCount > 0 ? (
                <>
                  {plural(o.listedCount, "listing", "listings")} in stock at a verified price, together <b className="tnum">{formatEur(o.listedValue)}</b>
                </>
              ) : (
                "No listing has a verified price yet, so nothing can be ordered online."
              )}
            </p>
          </div>
          <div className="status-grid">
            {(["published", "review", "draft", "archived"] as const).map((p) => (
              <a key={p} href={`/admin/inventory?publication=${p}`}>
                <span className="label">{p}</span>
                <b className="tnum">{byPub[p] ?? 0}</b>
              </a>
            ))}
          </div>
        </section>
      )}

      {may("settings.read") && (
        <section className="admin-card" aria-labelledby="system-h">
          <div className="flex items-center justify-between gap-4" style={{ marginBottom: 12 }}>
            <h2 id="system-h" className="h4">
              System
            </h2>
            <a className="link" href="/admin/settings">
              Launch status
            </a>
          </div>
          <dl className="system">
            <div>
              <dt>Email</dt>
              <dd>
                {mode === "console" ? "not sending (no provider configured)" : `sending via ${mode}`}
                {salesInbox() ? ` · sales inbox ${salesInbox()}` : ""}
              </dd>
            </div>
            <div>
              <dt>Mail queue</dt>
              <dd>
                {mail.pending === 0 && mail.failed === 0
                  ? "empty: every mail has been sent or recorded as not sendable"
                  : `${mail.pending} waiting to be sent or retried, ${mail.failed} given up after six attempts (see the order or enquiry for the error)`}
              </dd>
            </div>
            <div>
              <dt>Card payments</dt>
              <dd>{card?.name === "stripe" ? "Stripe" : card?.name === "sandbox" ? "sandbox: test only, no money moves" : "not configured"}</dd>
            </div>
            <div>
              <dt>Binding quote holds</dt>
              <dd>{site.features.reservations ? "on" : "off"} (RESERVATIONS_ENABLED)</dd>
            </div>
            <div>
              <dt>Condition grades on listings</dt>
              <dd>{site.features.gradesConfirmed ? "shown" : "hidden until the grading policy is confirmed"} (GRADES_CONFIRMED)</dd>
            </div>
          </dl>
        </section>
      )}
    </div>
  );
}
