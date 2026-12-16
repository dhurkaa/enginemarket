import { requirePermission } from "@/lib/auth";
import { notFound } from "next/navigation";
import { getLead, LEAD_STATUSES } from "@/lib/leads/service";
import { auditFor } from "@/lib/admin/audit";
import { fillTemplate, listStaff, listTemplates } from "@/lib/admin/team";
import { leadTimeline } from "@/lib/admin/timeline";
import { formatDateTime, formatEur } from "@/lib/format";
import { mailerMode } from "@/lib/mailer";
import { can } from "@/lib/permissions";
import { listSuppliers } from "@/lib/inventory/pricing";
import { addLeadNoteAction, saveQuotationAction, setLeadStatusAction } from "../../../actions";
import { MessageForm } from "../../message-form";
import { AssignCard, Timeline } from "../../team-ui";

export const metadata = { title: "Enquiry" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> };

export default async function LeadPage({ params, searchParams }: Props) {
  const user = await requirePermission("leads.read");
  const { id } = await params;
  const sp = await searchParams;
  const data = await getLead(id);
  if (!data) notFound();
  const { lead: l, notes, events, holds } = data;
  const mayWrite = can(user.role, "leads.write");
  // Set by an erasure on request (lib/privacy.ts) and by the retention job: the address is a placeholder.
  const removed = l.email.endsWith("@invalid.example");
  const [staff, templates, audits] = await Promise.all([listStaff(), mayWrite && !removed ? listTemplates() : Promise.resolve([]), auditFor("lead", l.id)]);
  const timeline = leadTimeline({ createdAt: l.createdAt, kind: l.kind, notify: l.notify ?? null, events, notes, holds, audits });
  const values = { name: l.name, ref: l.ref, engine: l.engineCode };
  const rows: [string, string | null | undefined][] = [
    ["Reference", l.ref],
    ["Type", l.kind],
    ["Received", formatDateTime(l.createdAt)],
    ["Customer type", l.customerType],
    ["Name", l.name],
    ["Email", l.email],
    ["Phone", l.phone],
    ["Country", l.country],
    ["Company", l.company],
    ["VAT ID", l.vatId],
    ["VIN", l.vin],
    ["Vehicle", l.vehicle],
  ];
  // What the site advertised when the customer asked, and the quotation the team prepared, live apart from
  // the free-form details: both are amounts, shown as amounts.
  const { advertised, quote, ...plainDetails } = (l.details ?? {}) as Record<string, unknown> & {
    advertised?: { kind?: string; cents?: number; at?: string };
    quote?: { priceCents?: number; deliveryCents?: number | null; vatNote?: string; validUntil?: string; by?: string; at?: string };
  };
  rows.push(...Object.entries(plainDetails).map(([k, v]) => [k, String(v)] as [string, string]));
  if (advertised?.cents != null)
    rows.push([
      "Advertised at enquiry",
      `${advertised.kind === "starting" ? "Starting from " : ""}${formatEur(advertised.cents / 100)}${advertised.at ? `, on ${formatDateTime(advertised.at)}` : ""}${advertised.kind === "starting" ? " (subject to confirmation)" : ""}`,
    ]);
  const suppliers = mayWrite && !removed && l.kind === "quote" ? await listSuppliers(false) : [];
  return (
    <div className="grid gap-6">
      <div className="admin-head">
        <div>
          <p className="label">
            <a className="link" href="/admin/leads">
              Enquiries
            </a>{" "}
            / {l.ref}
          </p>
          <h1 className="h2">{l.name}</h1>
        </div>
        <span className="chip chip--plain" data-testid="lead-status">
          {l.status}
        </span>
      </div>
      {removed && (
        <p className="notice" role="note">
          <span style={{ gridColumn: "1 / -1" }}>The personal data of this enquiry has been removed. Only its reference, type and dates remain.</span>
        </p>
      )}
      {sp.message && (
        <p className="notice notice--ok" role="status">
          <span style={{ gridColumn: "1 / -1" }}>Your message is on its way. What happened to it is shown in the timeline below.</span>
        </p>
      )}
      {sp.assigned && (
        <p className="notice notice--ok" role="status">
          <span style={{ gridColumn: "1 / -1" }}>Assignment saved.</span>
        </p>
      )}
      {sp.error && (
        <p className="notice notice--warn" role="alert">
          <span style={{ gridColumn: "1 / -1" }}>{sp.error}</span>
        </p>
      )}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)]">
        <div className="grid content-start gap-4">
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
                {l.engineId && (
                  <tr>
                    <th scope="row">Listing</th>
                    <td>
                      <a className="link mono" href={`/admin/inventory/${l.engineId}`}>
                        {l.engineCode} ({l.engineId})
                      </a>
                      {l.engineUrl && (
                        <>
                          {" · "}
                          <a className="link" href={l.engineUrl} target="_blank" rel="noopener">
                            public page
                          </a>
                        </>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            {l.message && (
              <div className="grid gap-2" style={{ marginTop: 20 }}>
                <h3 className="label">Message</h3>
                <p style={{ whiteSpace: "pre-wrap" }}>{l.message}</p>
              </div>
            )}
          </section>

          {(quote || (mayWrite && !removed && l.kind === "quote")) && (
            <section className="admin-card grid gap-4" id="quotation" aria-labelledby="quotation-h">
              <h2 className="h4" id="quotation-h">
                Quotation
              </h2>
              {quote?.priceCents != null && (
                <p role="status" data-testid="lead-quote">
                  <strong>Final offer: {formatEur(quote.priceCents / 100)}</strong>
                  {quote.deliveryCents != null ? `, delivery ${formatEur(quote.deliveryCents / 100)}` : ", delivery to be confirmed"}
                  {quote.vatNote ? ` · ${quote.vatNote}` : ""}
                  {quote.validUntil ? ` · valid until ${quote.validUntil}` : ""}
                  {quote.by ? ` · prepared by ${quote.by}` : ""}
                </p>
              )}
              {advertised?.cents != null && quote?.priceCents != null && quote.priceCents !== advertised.cents && (
                <p className="muted prose-sm">
                  Differs from the advertised {advertised.kind === "starting" ? "starting price" : "price"} ({formatEur(advertised.cents / 100)}) — advertised amounts are
                  indicative; this confirmed offer is what counts.
                </p>
              )}
              {mayWrite && !removed && l.kind === "quote" && (
                <form action={saveQuotationAction} className="grid gap-3">
                  <input type="hidden" name="id" value={l.id} />
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="field">
                      <label htmlFor="q-price">Final product price (€)</label>
                      <input
                        id="q-price"
                        name="price_eur"
                        className="input"
                        inputMode="decimal"
                        required
                        defaultValue={quote?.priceCents != null ? (quote.priceCents / 100).toFixed(2) : ""}
                      />
                      <p className="field__hint">After checking supplier availability and cost. The customer is only ever charged a confirmed amount.</p>
                    </div>
                    <div className="field">
                      <label htmlFor="q-delivery">Delivery cost (€)</label>
                      <input
                        id="q-delivery"
                        name="delivery_eur"
                        className="input"
                        inputMode="decimal"
                        defaultValue={quote?.deliveryCents != null ? (quote.deliveryCents / 100).toFixed(2) : ""}
                      />
                      <p className="field__hint">From the carrier, for this address. Empty while it is still being priced.</p>
                    </div>
                    <div className="field">
                      <label htmlFor="q-supplier">Supplier for this quotation</label>
                      <select id="q-supplier" name="supplier" className="select" defaultValue="">
                        <option value="">Not recorded</option>
                        {suppliers.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="q-vat">VAT treatment</label>
                      <input
                        id="q-vat"
                        name="vat_note"
                        className="input"
                        maxLength={120}
                        placeholder="e.g. incl. 23 % VAT, or reverse charge"
                        defaultValue={quote?.vatNote ?? ""}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="q-valid">Valid until</label>
                      <input id="q-valid" name="valid_until" type="date" className="input" defaultValue={quote?.validUntil ?? ""} />
                    </div>
                  </div>
                  <div>
                    <button className="btn" type="submit">
                      Save quotation
                    </button>
                  </div>
                  <p className="muted prose-sm">
                    Saving records the offer here and marks the enquiry “quoted”; it sends nothing. Send the quotation with “Write to {l.name.split(" ")[0]}” on the right, and
                    record payment and dispatch through Orders as usual.
                  </p>
                </form>
              )}
            </section>
          )}

          <section className="admin-card grid gap-4" id="timeline" aria-labelledby="timeline-h">
            <h2 className="h4" id="timeline-h">
              Timeline
            </h2>
            <Timeline items={timeline} empty="Nothing has happened yet." />
            {mayWrite && !removed && (
              <form action={addLeadNoteAction} className="grid gap-3 timeline__add">
                <input type="hidden" name="id" value={l.id} />
                <div className="field">
                  <label htmlFor="note">Add an internal note</label>
                  <textarea id="note" name="body" className="textarea" placeholder="Called back, quoted €…, waiting for the VIN…" required />
                  <p className="field__hint">Only the team sees notes.</p>
                </div>
                <div>
                  <button className="btn btn--secondary btn--sm" type="submit">
                    Add note
                  </button>
                </div>
              </form>
            )}
          </section>

          {mayWrite && !removed && (
            <section className="admin-card grid gap-4" aria-labelledby="reply-h">
              <h2 className="h4" id="reply-h">
                Reply to the customer
              </h2>
              <MessageForm
                entity="lead"
                id={l.id}
                to={l.email}
                defaultSubject={`Your enquiry ${l.ref}${l.engineCode ? ` (${l.engineCode})` : ""}`}
                templates={templates.map((t) => ({ id: t.id, name: t.name, subject: fillTemplate(t.subject, values), body: fillTemplate(t.body, values) }))}
                warning={
                  mailerMode() === "console"
                    ? "No mail provider is configured, so a reply written here is recorded but not delivered. Use “Open in my mail program” until one is set up."
                    : undefined
                }
              />
              <p className="prose-sm muted">
                Prefer your own mail program?{" "}
                <a className="link" href={`mailto:${l.email}?subject=${encodeURIComponent(`Your enquiry ${l.ref}${l.engineCode ? ` (${l.engineCode})` : ""}`)}`}>
                  Open in my mail program
                </a>
                . A reply sent that way is not recorded here: add a note.
              </p>
            </section>
          )}
        </div>
        <div className="grid content-start gap-4">
          <section className="admin-card grid gap-3">
            <h2 className="h4">Status</h2>
            {mayWrite ? (
              <form action={setLeadStatusAction} className="flex flex-wrap gap-2">
                <input type="hidden" name="id" value={l.id} />
                <label className="sr-only" htmlFor="status">
                  Status
                </label>
                <select id="status" name="status" className="select" defaultValue={l.status} style={{ width: "auto" }}>
                  {LEAD_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <button className="btn btn--sm" type="submit">
                  Update
                </button>
              </form>
            ) : (
              <p>
                <b>{l.status}</b>
              </p>
            )}
            <p className="prose-sm">New → Contacted → Quoted → Negotiating → Won / Lost. Spam hides it from the list. A first reply marks a new enquiry as contacted.</p>
          </section>
          <AssignCard entity="lead" id={l.id} assignedTo={l.assignedTo} staff={staff} me={user.id} canWrite={mayWrite && !removed} />
          {holds.length > 0 && (
            <section className="admin-card grid gap-2 prose-sm">
              <h2 className="h4">Reservation</h2>
              {holds.map((h) => (
                <p key={h.ref}>
                  <span className="mono">{h.ref}</span> · {h.status} · until {formatDateTime(h.until)}
                </p>
              ))}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
