import { requirePermission } from "@/lib/auth";
import { notFound } from "next/navigation";
import { getLead, LEAD_STATUSES } from "@/lib/leads/service";
import { auditFor } from "@/lib/admin/audit";
import { fillTemplate, listStaff, listTemplates } from "@/lib/admin/team";
import { leadTimeline } from "@/lib/admin/timeline";
import { formatDateTime } from "@/lib/format";
import { mailerMode } from "@/lib/mailer";
import { can } from "@/lib/permissions";
import { addLeadNoteAction, setLeadStatusAction } from "../../../actions";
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
