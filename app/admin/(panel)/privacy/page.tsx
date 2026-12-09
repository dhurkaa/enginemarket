import { requirePermission, requireSession, stepUpFresh } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { formatCents } from "@/lib/orders/pricing";
import { findCustomer, type OrderFate } from "@/lib/privacy";
import { eraseCustomerAction } from "../../privacy-actions";
import { StepUp } from "../step-up";

export const metadata = { title: "Customer data" };
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

const FATE: Record<OrderFate, { label: string; chip: string }> = {
  blocks: { label: "In progress: blocks erasing", chip: "chip chip--warn" },
  accounting: { label: "Kept as an accounting record, contact details removed", chip: "chip chip--plain" },
  remove: { label: "Emptied", chip: "chip chip--plain" },
};

export default async function PrivacyPage({ searchParams }: Props) {
  const sp = await searchParams;
  await requirePermission("customers.privacy");
  const s = await requireSession();
  const fresh = stepUpFresh(s);
  const email = (sp.email ?? "").trim().toLowerCase();
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 200;
  const found = valid ? await findCustomer(email) : null;
  const nothing = found != null && found.leads.length === 0 && found.orders.length === 0 && found.mails === 0;
  const blocked = found?.orders.filter((o) => o.fate === "blocks") ?? [];
  const remaining = found ? found.leads.filter((l) => !l.erased_at).length + found.orders.filter((o) => !o.erased_at).length + found.mails : 0;

  return (
    <div className="grid gap-6">
      <div className="admin-head">
        <div>
          <p className="label">Customer data</p>
          <h1 className="h2">Export or erase one customer</h1>
          <p className="muted">For a customer who asks what you hold about them, or asks you to delete it. A customer is found by the email address they used.</p>
        </div>
      </div>

      {sp.done && (
        <p className="notice notice--ok" role="status">
          <span style={{ gridColumn: "1 / -1" }}>Erased. {sp.done}.</span>
        </p>
      )}
      {sp.error && (
        <p className="notice notice--alert" role="alert">
          <span style={{ gridColumn: "1 / -1" }}>{sp.error}</span>
        </p>
      )}

      <form method="get" action="/admin/privacy" className="admin-card flex flex-wrap items-end gap-3" role="search">
        <span className="field" style={{ minWidth: 260, flex: 1 }}>
          <label htmlFor="privacy-email">Customer email address</label>
          <input id="privacy-email" name="email" type="email" className="input" defaultValue={email} autoComplete="off" spellCheck={false} required />
        </span>
        <button className="btn" type="submit">
          Find their data
        </button>
      </form>

      {email && !valid && (
        <p className="notice notice--alert" role="alert">
          <span style={{ gridColumn: "1 / -1" }}>That is not an email address.</span>
        </p>
      )}

      {nothing && (
        <section className="admin-card grid gap-2">
          <h2 className="h4">Nothing is held under {email}</h2>
          <p className="muted">No enquiry, order or stored mail uses this address. Check the spelling, or ask the customer which address they used.</p>
        </section>
      )}

      {found && !nothing && (
        <>
          <section className="admin-card grid gap-4" aria-labelledby="held-h">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="held-h" className="h4">
                Held under {found.email}
              </h2>
              <a className="btn btn--secondary" href={`/admin/privacy/export?email=${encodeURIComponent(found.email)}`}>
                Download everything (JSON)
              </a>
            </div>
            <p className="muted" style={{ fontSize: "0.8125rem" }}>
              The file holds their enquiries, orders, payments, reviews, the mails sent to them and your staff notes. Read it before you send it on. The download is recorded.
            </p>

            {found.orders.length > 0 && (
              <table className="data-table" data-testid="privacy-orders">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Status</th>
                    <th>Placed</th>
                    <th className="text-right">Total</th>
                    <th>If erased</th>
                  </tr>
                </thead>
                <tbody>
                  {found.orders.map((o) => (
                    <tr key={o.id}>
                      <td>
                        <a className="link" href={`/admin/orders/${o.id}`}>
                          {o.ref}
                        </a>
                      </td>
                      <td>{o.status.replace("_", " ")}</td>
                      <td className="tnum">{formatDateTime(o.created_at)}</td>
                      <td className="tnum text-right">{o.total_gross_cents == null ? "not set" : formatCents(o.total_gross_cents)}</td>
                      <td>
                        {o.erased_at ? (
                          <span className="muted">Already erased {formatDateTime(o.erased_at)}</span>
                        ) : (
                          <span className={FATE[o.fate].chip}>{FATE[o.fate].label}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {found.leads.length > 0 && (
              <table className="data-table" data-testid="privacy-leads">
                <thead>
                  <tr>
                    <th>Enquiry</th>
                    <th>Type</th>
                    <th>Status</th>
                    <th>Received</th>
                    <th>If erased</th>
                  </tr>
                </thead>
                <tbody>
                  {found.leads.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <a className="link" href={`/admin/leads/${l.id}`}>
                          {l.ref}
                        </a>
                      </td>
                      <td>{l.kind}</td>
                      <td>{l.status}</td>
                      <td className="tnum">{formatDateTime(l.created_at)}</td>
                      <td>
                        {l.erased_at ? <span className="muted">Already erased {formatDateTime(l.erased_at)}</span> : <span className="chip chip--plain">Emptied and closed</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <p className="muted">
              Also held: {found.reviews} {found.reviews === 1 ? "review" : "reviews"}, {found.notes} staff {found.notes === 1 ? "note" : "notes"}, {found.mails} stored{" "}
              {found.mails === 1 ? "mail" : "mails"}.
            </p>
          </section>

          <section className="admin-card grid gap-4" aria-labelledby="erase-h">
            <h2 id="erase-h" className="h4">
              Erase their personal data
            </h2>
            <ul className="prose-sm" style={{ paddingLeft: "1.1rem", listStyle: "disc" }}>
              <li>Enquiries, unpaid orders, reviews, staff notes and stored mails are emptied or deleted. Quote holds are released.</li>
              <li>
                A paid order stays as an accounting record: name, delivery address, items, payments and refunds. Its email, phone, vehicle, notes and private link are removed. How
                long such records must be kept is for you and your accountant; this tool does not delete them.
              </li>
              <li>An order still in progress blocks erasing. Complete or cancel it first.</li>
              <li>The payment provider keeps its own record of card payments. Erase there separately if the customer asks.</li>
              <li>This cannot be undone. The audit log keeps that an erasure happened, with a fingerprint of the address, not the address.</li>
            </ul>

            {remaining === 0 ? (
              <p className="notice notice--ok" role="status">
                <span style={{ gridColumn: "1 / -1" }}>Everything under this address has already been erased.</span>
              </p>
            ) : blocked.length > 0 ? (
              <p className="notice notice--alert" role="alert">
                <span style={{ gridColumn: "1 / -1" }}>
                  Cannot erase yet: {blocked.map((o) => o.ref).join(", ")} {blocked.length === 1 ? "is" : "are"} still in progress.
                </span>
              </p>
            ) : (
              <>
                <StepUp fresh={fresh} back="/admin/privacy" what="erase customer data" />
                <form action={eraseCustomerAction} className="flex flex-wrap items-end gap-3">
                  <input type="hidden" name="email" value={found.email} />
                  <span className="field" style={{ minWidth: 260, flex: 1 }}>
                    <label htmlFor="privacy-confirm">Type the address again to confirm</label>
                    <input id="privacy-confirm" name="confirm" type="email" className="input" autoComplete="off" spellCheck={false} required disabled={!fresh} />
                  </span>
                  <button className="btn" type="submit" disabled={!fresh}>
                    Erase this customer&apos;s data
                  </button>
                </form>
                {!fresh && <p className="muted">Confirm your password above, search the address again, then erase.</p>}
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
