import { requirePermission } from "@/lib/auth";
import { notFound } from "next/navigation";
import { getLead, LEAD_STATUSES } from "@/lib/leads/service";
import { formatDateTime } from "@/lib/format";
import { addLeadNoteAction, setLeadStatusAction } from "../../../actions";
import { NotifyChip } from "../../notify-chip";

export const metadata = { title: "Enquiry" };

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("leads.read");
  const { id } = await params;
  const data = await getLead(id);
  if (!data) notFound();
  const { lead: l, notes, events, holds } = data;
  // Set by an erasure on request (lib/privacy.ts) and by the retention job: the address is a placeholder.
  const removed = l.email.endsWith("@invalid.example");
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
    ...Object.entries(l.details ?? {}).map(([k, v]) => [k, String(v)] as [string, string]),
  ];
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
        {!removed && (
          <a className="btn" href={`mailto:${l.email}?subject=${encodeURIComponent(`Your enquiry ${l.ref}${l.engineCode ? ` (${l.engineCode})` : ""}`)}`}>
            Reply by email
          </a>
        )}
      </div>

      {removed && (
        <p className="notice" role="note">
          <span style={{ gridColumn: "1 / -1" }}>The personal data of this enquiry has been removed. Only its reference, type and dates remain.</span>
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

          <section className="admin-card grid gap-4">
            <h2 className="h4">Internal notes</h2>
            <form action={addLeadNoteAction} className="grid gap-3">
              <input type="hidden" name="id" value={l.id} />
              <label className="sr-only" htmlFor="note">
                New note
              </label>
              <textarea id="note" name="body" className="textarea" placeholder="Called back, quoted €…, waiting for VIN…" required />
              <div>
                <button className="btn btn--sm" type="submit">
                  Add note
                </button>
              </div>
            </form>
            {notes.length === 0 ? (
              <p className="muted prose-sm">No notes yet.</p>
            ) : (
              <ul className="grid gap-3">
                {notes.map((n) => (
                  <li key={n.id} className="border-t border-[var(--line)] pt-3">
                    <p className="label">
                      {n.author} · {formatDateTime(n.createdAt)}
                    </p>
                    <p style={{ whiteSpace: "pre-wrap" }}>{n.body}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="grid content-start gap-4">
          <section className="admin-card grid gap-3">
            <h2 className="h4">Status</h2>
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
            <p className="prose-sm">New → Contacted → Quoted → Negotiating → Won / Lost. Spam hides it from the list.</p>
            {events.length > 0 && (
              <ul className="grid gap-1 prose-sm">
                {events.map((e) => (
                  <li key={e.id}>
                    {formatDateTime(e.createdAt)}: {e.from ?? "—"} → <b>{e.to}</b> ({e.actor})
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="admin-card grid gap-2 prose-sm">
            <h2 className="h4">Notifications</h2>
            <p className="flex items-center justify-between gap-2">
              To the business <NotifyChip n={l.notify?.business} />
            </p>
            <p className="flex items-center justify-between gap-2">
              To the customer <NotifyChip n={l.notify?.customer} />
            </p>
            <p>“Not sent” means no mail provider was configured: the enquiry is only here.</p>
          </section>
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
