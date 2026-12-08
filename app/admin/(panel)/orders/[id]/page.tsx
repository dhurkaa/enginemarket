import { notFound } from "next/navigation";
import { getOrderById } from "@/lib/orders/service";
import { getSettings } from "@/lib/settings";
import { formatDateTime, formatEur } from "@/lib/format";
import { orderAction } from "../../../order-actions";

export const metadata = { title: "Order" };
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> };

const REASON: Record<string, string> = {
  fitment: "Confirm the fit for the customer's vehicle (VIN below if given).",
  delivery: "Price the delivery to this address: no confirmed rate for the country.",
  vat: "Business outside Slovakia with a VAT ID: decide the VAT treatment (reverse charge?) before confirming.",
};

export default async function OrderAdminPage({ params, searchParams }: Props) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const o = await getOrderById(id);
  if (!o) notFound();
  const s = await getSettings();
  const rate = s.ordering.rates[o.ship_country];
  const rows: [string, string | null][] = [
    ["Reference", o.ref],
    ["Status", o.status],
    ["Placed", formatDateTime(o.created_at)],
    ["Held until", o.expires_at ? formatDateTime(o.expires_at) : null],
    ["Customer", `${o.name} (${o.customer_type})`],
    ["Company", o.company],
    ["VAT ID", o.vat_id],
    ["Email", o.email],
    ["Phone", o.phone],
    ["Deliver to", [o.ship_name, o.ship_street, `${o.ship_postcode} ${o.ship_town}`, o.ship_country].join(", ")],
    ["VIN", o.vin],
    ["Vehicle", o.vehicle],
    ["Notes", o.notes],
    ["Payment method", o.payment_method === "card" ? "Card (hosted checkout)" : "Bank transfer"],
    ["Carrier", o.carrier],
    ["Tracking", [o.tracking_number, o.tracking_url].filter(Boolean).join(" · ") || null],
    ["Cancel reason", o.cancel_reason],
  ];
  const can = (...st: string[]) => st.includes(o.status);

  return (
    <div className="grid gap-6">
      <div className="admin-head">
        <div>
          <p className="label">
            <a className="link" href="/admin/orders">
              Orders
            </a>{" "}
            / {o.ref}
          </p>
          <h1 className="h2">
            {o.ref} · {o.status.replace("_", " ")}
          </h1>
        </div>
        <a className="btn btn--secondary" href={`mailto:${o.email}?subject=${encodeURIComponent(`Your order ${o.ref}`)}`}>
          Email the customer
        </a>
      </div>

      {sp.saved && (
        <p className="notice notice--ok" role="status">
          <span style={{ gridColumn: "1 / -1" }}>{sp.saved}</span>
        </p>
      )}
      {sp.error && (
        <p className="notice notice--alert" role="alert">
          <span style={{ gridColumn: "1 / -1" }}>{sp.error}</span>
        </p>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)]">
        <div className="grid content-start gap-4">
          <section className="admin-card">
            <h2 className="h4">Engines</h2>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Listing</th>
                  <th>SKU</th>
                  <th>Price incl. VAT</th>
                  <th>VAT</th>
                </tr>
              </thead>
              <tbody>
                {o.items.map((i) => (
                  <tr key={i.engine_id}>
                    <td>
                      <a className="link" href={`/admin/inventory/${i.engine_id}`}>
                        {i.title}
                      </a>
                    </td>
                    <td className="mono">{i.sku}</td>
                    <td className="tnum">{formatEur(i.unit_gross)}</td>
                    <td className="tnum">
                      {formatEur(i.unit_vat)} ({Math.round(i.vat_rate * 1000) / 10} %)
                    </td>
                  </tr>
                ))}
                <tr>
                  <td colSpan={2}>Delivery</td>
                  <td className="tnum">{o.shipping_gross != null ? formatEur(o.shipping_gross) : "to confirm"}</td>
                  <td className="tnum">{o.shipping_vat != null ? formatEur(o.shipping_vat) : ""}</td>
                </tr>
                <tr>
                  <th colSpan={2}>Total</th>
                  <th className="tnum">{o.total_gross != null ? formatEur(o.total_gross) : "—"}</th>
                  <td />
                </tr>
              </tbody>
            </table>
          </section>

          <section className="admin-card">
            <h2 className="h4">Details</h2>
            <table className="spec">
              <tbody>
                {rows
                  .filter(([, v]) => v)
                  .map(([k, v]) => (
                    <tr key={k}>
                      <th scope="row">{k}</th>
                      <td className={k === "VIN" || k === "Reference" ? "mono" : ""}>{v}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </section>

          <section className="admin-card">
            <h2 className="h4">Payments</h2>
            {o.payments.length === 0 ? (
              <p className="muted">No payment yet.</p>
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Started</th>
                    <th>Provider</th>
                    <th>Reference</th>
                    <th>Amount</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {o.payments.map((p) => (
                    <tr key={p.id}>
                      <td className="tnum">{formatDateTime(p.created_at)}</td>
                      <td>{p.provider}</td>
                      <td className="mono">{p.intent_ref ?? p.provider_ref ?? "—"}</td>
                      <td className="tnum">{formatEur(p.amount)}</td>
                      <td>
                        <span className="chip chip--plain">{p.status}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="admin-card">
            <h2 className="h4">History</h2>
            <ol className="grid gap-2" style={{ fontSize: "0.875rem" }}>
              {o.events.map((e, k) => (
                <li key={k} className="grid gap-1 sm:grid-cols-[200px_1fr]">
                  <span className="tnum muted">{formatDateTime(e.created_at)}</span>
                  <span>
                    <b>{e.type.replace(/_/g, " ")}</b>
                    {e.to_status && e.from_status !== e.to_status ? ` → ${e.to_status}` : ""} · {e.actor}
                    {e.type.startsWith("mail_") && (
                      <span className="muted">
                        {" "}
                        (customer: {(e.data.customer as { mode?: string; delivered?: boolean })?.delivered ? "sent" : (e.data.customer as { mode?: string })?.mode === "console" ? "not sent, mail not configured" : "failed"})
                      </span>
                    )}
                    {e.type === "paid_after_close" && <b style={{ color: "#b42318" }}> Money received after the order closed: refund or re-open by hand.</b>}
                    {e.type === "payment_mismatch" && <b style={{ color: "#b42318" }}> The provider reported a different amount: not treated as paid.</b>}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <div className="grid content-start gap-4">
          {can("pending_confirmation") && (
            <form action={orderAction} className="admin-card grid gap-3">
              <input type="hidden" name="id" value={o.id} />
              <input type="hidden" name="op" value="confirm" />
              <h2 className="h4">Confirm the order</h2>
              <ul className="grid gap-1" style={{ fontSize: "0.875rem", listStyle: "disc", paddingLeft: 18 }}>
                {o.confirm_reasons.map((r) => (
                  <li key={r}>{REASON[r] ?? r}</li>
                ))}
              </ul>
              <div className="field">
                <label htmlFor="shipping">Delivery price incl. VAT (EUR)</label>
                <input id="shipping" name="shipping" className="input" inputMode="decimal" defaultValue={rate != null ? String(rate) : ""} required />
              </div>
              <div className="field">
                <label htmlFor="note">Message to the customer (optional)</label>
                <textarea id="note" name="note" className="textarea" rows={3} placeholder="e.g. Fit confirmed for your VIN; delivery by pallet in 3–4 working days." />
              </div>
              <button className="btn" type="submit">
                Confirm and send the payment step
              </button>
            </form>
          )}

          {can("awaiting_payment") && o.payment_method === "bank_transfer" && (
            <form action={orderAction} className="admin-card grid gap-3">
              <input type="hidden" name="id" value={o.id} />
              <input type="hidden" name="op" value="paid" />
              <h2 className="h4">Bank transfer received</h2>
              <p className="prose-sm">Only after the money is on the account: {o.total_gross != null ? formatEur(o.total_gross) : ""} with reference {o.ref}.</p>
              <div className="field">
                <label htmlFor="reference">Bank statement reference</label>
                <input id="reference" name="reference" className="input" />
              </div>
              <button className="btn" type="submit">
                Record the payment
              </button>
            </form>
          )}
          {can("awaiting_payment") && o.payment_method === "card" && (
            <div className="admin-card">
              <h2 className="h4">Waiting for the card payment</h2>
              <p className="prose-sm">The customer pays from their order page. The order turns paid when the payment provider confirms it (signed webhook).</p>
            </div>
          )}

          {can("paid") && (
            <form action={orderAction} className="admin-card grid gap-3">
              <input type="hidden" name="id" value={o.id} />
              <input type="hidden" name="op" value="ship" />
              <h2 className="h4">Ship</h2>
              <div className="field">
                <label htmlFor="carrier">Carrier</label>
                <input id="carrier" name="carrier" className="input" required />
              </div>
              <div className="field">
                <label htmlFor="tracking">Tracking number</label>
                <input id="tracking" name="tracking" className="input input--mono" />
              </div>
              <div className="field">
                <label htmlFor="trackingUrl">Tracking link (https://…)</label>
                <input id="trackingUrl" name="trackingUrl" className="input" type="url" />
              </div>
              <button className="btn" type="submit">
                Mark as shipped and notify
              </button>
            </form>
          )}

          {can("shipped") && (
            <form action={orderAction} className="admin-card grid gap-3">
              <input type="hidden" name="id" value={o.id} />
              <input type="hidden" name="op" value="deliver" />
              <h2 className="h4">Delivery</h2>
              <p className="muted">Only once the carrier confirms delivery. The customer gets a thank-you mail with a link to review the order.</p>
              <button className="btn" type="submit">
                Mark as delivered
              </button>
            </form>
          )}

          {can("pending_confirmation", "awaiting_payment") && (
            <form action={orderAction} className="admin-card grid gap-3">
              <input type="hidden" name="id" value={o.id} />
              <input type="hidden" name="op" value="cancel" />
              <h2 className="h4">Cancel</h2>
              <p className="prose-sm">Releases the engine at once. Nothing has been charged.</p>
              <div className="field">
                <label htmlFor="reason">Reason (sent to the customer)</label>
                <input id="reason" name="reason" className="input" />
              </div>
              <button className="btn btn--secondary" type="submit">
                Cancel the order
              </button>
            </form>
          )}

          {can("paid", "shipped", "delivered") && (
            <form action={orderAction} className="admin-card grid gap-3">
              <input type="hidden" name="id" value={o.id} />
              <input type="hidden" name="op" value="refund" />
              <h2 className="h4">Refund</h2>
              <p className="prose-sm">
                Refunds the full amount.{" "}
                {o.payments.some((p) => p.provider === "bank_transfer" && p.status === "succeeded")
                  ? "Bank transfer: send the money back first, then record it here."
                  : "Card: the refund is sent through the payment provider."}
              </p>
              <label className="check">
                <input type="checkbox" name="restock" />
                <span>Put the engine back on sale</span>
              </label>
              <div className="field">
                <label htmlFor="rnote">Note (sent to the customer)</label>
                <input id="rnote" name="note" className="input" />
              </div>
              <div className="field">
                <label htmlFor="rconfirm">Type REFUND to confirm</label>
                <input id="rconfirm" name="confirm" className="input input--mono" autoComplete="off" />
              </div>
              <button className="btn btn--secondary" type="submit">
                Refund {o.total_gross != null ? formatEur(o.total_gross) : ""}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
