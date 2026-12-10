import { auditFor } from "@/lib/admin/audit";
import { fillTemplate, listStaff, listTemplates } from "@/lib/admin/team";
import { orderTimeline } from "@/lib/admin/timeline";
import { mailerMode } from "@/lib/mailer";
import { MessageForm } from "../../message-form";
import { AssignCard, Timeline } from "../../team-ui";
import { documentsFor, documentsReady } from "@/lib/documents/service";
import { notFound } from "next/navigation";
import { getOrderById, type Attention } from "@/lib/orders/service";
import { outboxFor } from "@/lib/outbox";
import { requirePermission } from "@/lib/auth";
import { can as allowed, type Permission } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";
import { formatDateTime } from "@/lib/format";
import { centsToDecimal, formatCents, remainingCents } from "@/lib/orders/pricing";
import { orderAction } from "../../../order-actions";

export const metadata = { title: "Order" };
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> };

const REASON: Record<string, string> = {
  fitment: "Confirm the fit for the customer's vehicle (VIN below if given).",
  delivery: "Price the delivery to this address: no confirmed rate for the country.",
  vat: "Delivery outside the home country: decide the VAT treatment (reverse charge for a valid VAT ID, destination rate for consumers under OSS) before confirming.",
};

const ATTENTION_TEXT: Record<Attention, string> = {
  refund_due: "Money was received after the order closed (cancelled, expired with the engine gone, or already refunded). Refund it below.",
  duplicate_payment: "The customer paid more than once. Refund the extra payment below.",
  payment_mismatch: "The provider reported an amount or currency that does not match the order. Not treated as paid. Check the provider dashboard, then refund or resolve.",
  refund_failed: "A refund was refused by the payment provider. Check the provider dashboard and try again, or resolve with a note.",
  refund_unknown: "A refund was started but its result is unknown and can no longer be retried safely. Check the provider dashboard, then resolve with a note.",
};

export default async function OrderAdminPage({ params, searchParams }: Props) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const user = await requirePermission("orders.read");
  const may = (p: Permission) => allowed(user.role, p);
  const o = await getOrderById(id);
  if (!o) notFound();
  const mails = await outboxFor("order", o.id);
  const waiting = mails.filter((m) => m.status === "pending");
  const s = await getSettings();
  const [staff, templates, audits] = await Promise.all([listStaff(), may("orders.manage") && !o.erased_at ? listTemplates() : Promise.resolve([]), auditFor("order", o.id)]);
  const timeline = orderTimeline(o.events, audits);
  const values = { name: o.name, ref: o.ref, engine: o.items.map((i) => i.code).join(", ") };
  const docs = await documentsFor(o, s);
  const docsReady = documentsReady(s);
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
  const left = (p: (typeof o.payments)[number]) => remainingCents(p.amount_cents, p.refunded_cents);
  const refundable = o.payments.filter((p) => ["succeeded", "partially_refunded"].includes(p.status) && left(p) > 0);
  const moneyFlags = o.attention.filter((a) => ["refund_due", "duplicate_payment", "payment_mismatch", "refund_failed"].includes(a));
  const canRefund = refundable.length > 0 && (can("paid", "shipped", "delivered") || moneyFlags.length > 0);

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
        {!o.erased_at && (
          <a className="btn btn--secondary" href={`mailto:${o.email}?subject=${encodeURIComponent(`Your order ${o.ref}`)}`}>
            Email the customer
          </a>
        )}
      </div>

      {o.erased_at && (
        <p className="notice" role="note">
          <span style={{ gridColumn: "1 / -1" }}>
            The customer asked for their data to be removed on {formatDateTime(o.erased_at)}. Contact details, vehicle, notes and the order link are gone; no mail is sent for this
            order.{o.paid_at ? " What remains is the accounting record." : ""}
          </span>
        </p>
      )}

      {sp.saved && (
        <p className="notice notice--ok" role="status">
          <span style={{ gridColumn: "1 / -1" }}>{sp.saved}</span>
        </p>
      )}
      {sp.message && (
        <p className="notice notice--ok" role="status">
          <span style={{ gridColumn: "1 / -1" }}>Your message is on its way. What happened to it is shown in the timeline.</span>
        </p>
      )}
      {sp.assigned && (
        <p className="notice notice--ok" role="status">
          <span style={{ gridColumn: "1 / -1" }}>Assignment saved.</span>
        </p>
      )}
      {sp.error && (
        <p className="notice notice--alert" role="alert">
          <span style={{ gridColumn: "1 / -1" }}>{sp.error}</span>
        </p>
      )}

      {waiting.length > 0 && (
        <p className="notice notice--warn" role="status">
          <span style={{ gridColumn: "1 / -1" }}>
            {waiting.length === 1 ? "One mail for this order is" : `${waiting.length} mails for this order are`} still waiting to be sent
            {waiting.some((m) => m.error) ? ` (last error: ${waiting.find((m) => m.error)?.error})` : ""}. They are retried automatically.
          </span>
        </p>
      )}

      {o.attention.length > 0 && (
        <section className="admin-card grid gap-3" aria-labelledby="attention-h" data-attention>
          <h2 className="h4" id="attention-h">
            Needs attention
          </h2>
          <ul className="grid gap-3">
            {o.attention.map((a) => (
              <li key={a} className="notice notice--warn">
                <span style={{ gridColumn: "1 / -1" }} className="grid gap-2">
                  <strong>{a.replace(/_/g, " ")}</strong>
                  <span>{ATTENTION_TEXT[a] ?? a}</span>
                  {may("payments.refund") && (
                    <form action={orderAction} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="id" value={o.id} />
                      <input type="hidden" name="op" value="resolve" />
                      <input type="hidden" name="flag" value={a} />
                      <span className="field" style={{ minWidth: 240, flex: 1 }}>
                        <label htmlFor={`resolve-${a}`}>Resolved how? (kept in the history)</label>
                        <input id={`resolve-${a}`} name="note" className="input" minLength={5} required />
                      </span>
                      <button className="btn btn--secondary btn--sm" type="submit">
                        Mark resolved
                      </button>
                    </form>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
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
                    <td className="tnum">{formatCents(i.unit_gross_cents)}</td>
                    <td className="tnum">
                      {formatCents(i.unit_vat_cents)} ({Math.round(i.vat_rate * 1000) / 10} %)
                    </td>
                  </tr>
                ))}
                <tr>
                  <td colSpan={2}>Delivery</td>
                  <td className="tnum">{o.shipping_gross_cents != null ? formatCents(o.shipping_gross_cents) : "to confirm"}</td>
                  <td className="tnum">{o.shipping_vat_cents != null ? formatCents(o.shipping_vat_cents) : ""}</td>
                </tr>
                <tr>
                  <th colSpan={2}>Total</th>
                  <th className="tnum">{o.total_gross_cents != null ? formatCents(o.total_gross_cents) : "—"}</th>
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
                    <th>Refunded</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {o.payments.map((p) => (
                    <tr key={p.id}>
                      <td className="tnum">{formatDateTime(p.created_at)}</td>
                      <td>{p.provider}</td>
                      <td className="mono">{p.intent_ref ?? p.provider_ref ?? "—"}</td>
                      <td className="tnum">{formatCents(p.amount_cents)}</td>
                      <td className="tnum">{p.refunded_cents ? formatCents(p.refunded_cents) : "—"}</td>
                      <td>
                        <span className={`chip ${["succeeded"].includes(p.status) ? "chip--plain" : p.status === "pending" ? "chip--warn" : "chip--plain"}`}>
                          {p.status.replace("_", " ")}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="admin-card" aria-labelledby="documents-h" data-documents>
            <h2 className="h4" id="documents-h">
              Documents
            </h2>
            {!docsReady ? (
              <p className="muted">
                No documents yet: an order confirmation and an invoice are produced once the company&apos;s legal name, full address and VAT ID are entered in{" "}
                <a className="link" href="/admin/settings">
                  Settings
                </a>
                .
              </p>
            ) : (
              <ul className="grid gap-2">
                <li>
                  {docs.confirmation ? (
                    <a className="link" href={`/admin/orders/${o.id}/confirmation`} target="_blank" rel="noopener">
                      Order confirmation (PDF)
                    </a>
                  ) : (
                    <span className="muted">Order confirmation: not for a cancelled, expired, refunded or erased order.</span>
                  )}
                </li>
                <li>
                  {docs.invoice ? (
                    <>
                      <a className="link" href={`/admin/orders/${o.id}/invoice`} target="_blank" rel="noopener">
                        Invoice <span className="mono">{docs.invoice.number}</span> (PDF)
                      </a>{" "}
                      <span className="muted tnum">
                        issued {formatDateTime(docs.invoice.issuedAt)} by {docs.invoice.issuedBy === "system" ? "the system, on payment" : docs.invoice.issuedBy}
                      </span>
                    </>
                  ) : docs.canIssue && may("payments.record") ? (
                    <form action={orderAction} className="flex flex-wrap items-center gap-3">
                      <input type="hidden" name="id" value={o.id} />
                      <input type="hidden" name="op" value="invoice" />
                      <span className="muted">Paid, but no invoice yet (the company details were entered after the payment).</span>
                      <button className="btn btn--sm" type="submit">
                        Issue invoice
                      </button>
                    </form>
                  ) : (
                    <span className="muted">
                      {docs.canIssue ? "Invoice: not issued yet. Someone who may record payments can issue it." : "Invoice: issued automatically when the order is paid."}
                    </span>
                  )}
                </li>
              </ul>
            )}
          </section>

          {o.refunds.length > 0 && (
            <section className="admin-card">
              <h2 className="h4">Refunds</h2>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Requested</th>
                    <th>By</th>
                    <th>Amount</th>
                    <th>Status</th>
                    <th>Reference / error</th>
                  </tr>
                </thead>
                <tbody>
                  {o.refunds.map((r) => (
                    <tr key={r.id}>
                      <td className="tnum">{formatDateTime(r.created_at)}</td>
                      <td>{r.actor}</td>
                      <td className="tnum">{formatCents(r.amount_cents)}</td>
                      <td>
                        <span className={`chip ${r.status === "failed" ? "chip--warn" : "chip--plain"}`}>{r.status}</span>
                      </td>
                      <td className="mono">{r.error ?? r.provider_ref ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="muted" style={{ fontSize: "0.8125rem", marginTop: 8 }}>
                Refunded in total: {formatCents(o.refunded_total_cents)}
              </p>
            </section>
          )}

          <section className="admin-card grid gap-4" id="timeline" aria-labelledby="timeline-h">
            <h2 className="h4" id="timeline-h">
              Timeline
            </h2>
            <Timeline items={timeline} empty="Nothing has happened yet." />
          </section>

          {may("orders.manage") && !o.erased_at && (
            <section className="admin-card grid gap-4" aria-labelledby="message-h">
              <h2 className="h4" id="message-h">
                Write to the customer
              </h2>
              <MessageForm
                entity="order"
                id={o.id}
                to={o.email}
                defaultSubject={`Your order ${o.ref}`}
                templates={templates.map((t) => ({ id: t.id, name: t.name, subject: fillTemplate(t.subject, values), body: fillTemplate(t.body, values) }))}
                warning={mailerMode() === "console" ? "No mail provider is configured, so a message written here is recorded but not delivered." : undefined}
              />
            </section>
          )}
        </div>

        <div className="grid content-start gap-4">
          <AssignCard entity="order" id={o.id} assignedTo={o.assigned_to} staff={staff} me={user.id} canWrite={may("orders.manage") && !o.erased_at} />
          {can("pending_confirmation") && may("orders.manage") && (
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

          {(can("awaiting_payment") || (can("expired") && o.total_gross_cents != null)) && o.payment_method === "bank_transfer" && may("payments.record") && (
            <form action={orderAction} className="admin-card grid gap-3">
              <input type="hidden" name="id" value={o.id} />
              <input type="hidden" name="op" value="paid" />
              <h2 className="h4">Bank transfer received</h2>
              <p className="prose-sm">
                Only after the money is on the account: {o.total_gross_cents != null ? formatCents(o.total_gross_cents) : ""} with reference {o.ref}.
                {o.status === "expired" ? " The hold has run out: the payment is accepted only if the engine is still free." : ""}
              </p>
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

          {can("paid") && may("orders.fulfil") && (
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

          {can("shipped") && may("orders.fulfil") && (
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

          {can("pending_confirmation", "awaiting_payment") && may("orders.manage") && (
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

          {canRefund && may("payments.refund") && (
            <form action={orderAction} className="admin-card grid gap-3">
              <input type="hidden" name="id" value={o.id} />
              <input type="hidden" name="op" value="refund" />
              <h2 className="h4">Refund</h2>
              <p className="prose-sm">
                {refundable.some((p) => p.provider === "bank_transfer")
                  ? "Bank transfer: send the money back first, then record it here."
                  : "Card: the refund is sent through the payment provider. A refused refund is recorded and flagged; nothing is booked."}
              </p>
              {refundable.length > 1 ? (
                <div className="field">
                  <label htmlFor="rpayment">Payment to refund</label>
                  <select id="rpayment" name="payment" className="select">
                    {refundable.map((p) => (
                      <option key={p.id} value={p.id}>
                        {formatDateTime(p.created_at)} · {p.provider} · {formatCents(left(p))} left
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <input type="hidden" name="payment" value={refundable[0].id} />
              )}
              <div className="field">
                <label htmlFor="ramount">Amount in euros</label>
                <input id="ramount" name="amount" className="input input--mono" inputMode="decimal" placeholder={centsToDecimal(left(refundable[0]))} />
                <span className="field__hint">Leave empty to refund everything left on the payment ({formatCents(left(refundable[0]))}).</span>
              </div>
              {can("paid", "shipped", "delivered") && (
                <label className="check">
                  <input type="checkbox" name="restock" />
                  <span>Put the engine back on sale once the order is fully refunded</span>
                </label>
              )}
              <div className="field">
                <label htmlFor="rnote">Note (sent to the customer)</label>
                <input id="rnote" name="note" className="input" />
              </div>
              <div className="field">
                <label htmlFor="rconfirm">Type REFUND to confirm</label>
                <input id="rconfirm" name="confirm" className="input input--mono" autoComplete="off" />
              </div>
              <button className="btn btn--secondary" type="submit">
                Refund
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
