import { listOrders, orderCounts, ORDER_STATUSES } from "@/lib/orders/service";
import { formatDateTime, formatEur } from "@/lib/format";

export const metadata = { title: "Orders" };
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

const LABEL: Record<string, string> = {
  pending_confirmation: "to confirm",
  awaiting_payment: "awaiting payment",
  paid: "paid · to ship",
  shipped: "shipped",
  delivered: "delivered",
  cancelled: "cancelled",
  expired: "expired",
  refunded: "refunded",
};

export default async function OrdersPage({ searchParams }: Props) {
  const sp = await searchParams;
  const [orders, counts] = await Promise.all([listOrders({ status: sp.status, q: sp.q?.slice(0, 80) }), orderCounts()]);
  return (
    <div className="grid gap-6">
      <div className="admin-head">
        <div>
          <p className="label">Orders</p>
          <h1 className="h2">
            {orders.length} {sp.status ? LABEL[sp.status] : ""} order{orders.length === 1 ? "" : "s"}
          </h1>
        </div>
        <a className="btn btn--secondary" href="/admin/settings#ordering">
          Ordering settings
        </a>
      </div>

      <div className="status-grid">
        {ORDER_STATUSES.map((s) => (
          <a key={s} href={`/admin/orders?status=${s}`} aria-current={sp.status === s ? "page" : undefined}>
            <span className="label">{LABEL[s]}</span>
            <b className="tnum">{counts[s] ?? 0}</b>
          </a>
        ))}
      </div>

      <form className="admin-card flex flex-wrap items-end gap-3" method="get">
        <div className="field">
          <label htmlFor="q">Search</label>
          <input id="q" name="q" className="input" defaultValue={sp.q ?? ""} placeholder="Reference, name or email" style={{ minWidth: 260 }} />
        </div>
        {sp.status && <input type="hidden" name="status" value={sp.status} />}
        <button className="btn" type="submit">
          Search
        </button>
        <a className="btn btn--secondary" href="/admin/orders">
          All orders
        </a>
      </form>

      <div className="admin-card table-scroll" style={{ padding: 0 }}>
        {orders.length === 0 ? (
          <p className="muted" style={{ padding: 22 }}>
            No orders match. Orders appear here once ordering is switched on under Settings and a customer checks out.
          </p>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>Placed</th>
                <th>Order</th>
                <th>Customer</th>
                <th>Engines</th>
                <th>Total</th>
                <th>Payment</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id}>
                  <td className="tnum" style={{ whiteSpace: "nowrap" }}>
                    {formatDateTime(o.created_at)}
                  </td>
                  <td className="mono">
                    <a className="link" href={`/admin/orders/${o.id}`}>
                      {o.ref}
                    </a>
                  </td>
                  <td>
                    {o.name}
                    <span className="block muted" style={{ fontSize: "0.8125rem" }}>
                      {o.email} · {o.ship_country}
                    </span>
                  </td>
                  <td className="mono">{o.codes}</td>
                  <td className="tnum">{o.total_gross != null ? formatEur(o.total_gross) : `${formatEur(o.items_gross)} + delivery`}</td>
                  <td>{o.payment_method === "card" ? "Card" : "Transfer"}</td>
                  <td>
                    <span className={`chip ${o.status === "pending_confirmation" || o.status === "paid" ? "chip--warn" : "chip--plain"}`}>{LABEL[o.status]}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
