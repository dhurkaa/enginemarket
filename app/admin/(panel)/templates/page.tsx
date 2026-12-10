import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { listTemplates, TEMPLATE_FIELDS } from "@/lib/admin/team";
import { formatDateTime } from "@/lib/format";
import { can } from "@/lib/permissions";
import { templateAction } from "../../team-actions";

export const metadata = { title: "Reply templates" };

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export default async function TemplatesPage({ searchParams }: Props) {
  const user = await requireAdmin();
  if (!can(user.role, "leads.read") && !can(user.role, "orders.read")) redirect("/admin?denied=leads.read");
  const mayWrite = can(user.role, "leads.write") || can(user.role, "orders.manage");
  const sp = await searchParams;
  const templates = await listTemplates();
  const editing = templates.find((t) => t.id === sp.edit) ?? null;

  return (
    <div className="grid gap-6">
      <div className="admin-head">
        <div>
          <p className="label">Reply templates</p>
          <h1 className="h2">
            {templates.length} template{templates.length === 1 ? "" : "s"}
          </h1>
        </div>
      </div>
      {sp.saved && (
        <p className="notice notice--ok" role="status">
          <span style={{ gridColumn: "1 / -1" }}>{sp.saved === "deleted" ? "The template was deleted." : "The template was saved."}</span>
        </p>
      )}
      {sp.error && (
        <p className="notice notice--warn" role="alert">
          <span style={{ gridColumn: "1 / -1" }}>{sp.error}</span>
        </p>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <section className="grid content-start gap-4" aria-label="Templates">
          {templates.length === 0 ? (
            <div className="admin-card grid gap-2">
              <p>
                <strong>No templates yet.</strong>
              </p>
              <p className="muted prose-sm">
                A template is a text the team writes again and again: asking for the VIN, saying an engine is sold, sending a quote. Write it once here; it can then be picked when
                replying from an enquiry or an order, and changed before it is sent. The shop ships with none, so that nothing is said to a customer that the business did not
                write.
              </p>
            </div>
          ) : (
            templates.map((t) => (
              <article key={t.id} className="admin-card grid gap-2" data-template={t.name}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="h4">{t.name}</h2>
                  <p className="muted prose-sm tnum">
                    {t.updatedBy} · {formatDateTime(t.updatedAt)}
                  </p>
                </div>
                <p>
                  <span className="label">Subject</span> {t.subject}
                </p>
                <p className="template-body">{t.body}</p>
                {mayWrite && (
                  <div className="flex flex-wrap gap-2">
                    <a className="btn btn--secondary btn--sm" href={`/admin/templates?edit=${t.id}#template-form`}>
                      Edit
                    </a>
                    <details className="inline-confirm">
                      <summary className="btn btn--secondary btn--sm">Delete</summary>
                      <form action={templateAction} className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="op" value="delete" />
                        <input type="hidden" name="id" value={t.id} />
                        <span className="prose-sm">Delete “{t.name}”? Messages already sent keep their text.</span>
                        <button className="btn btn--sm" type="submit">
                          Delete the template
                        </button>
                      </form>
                    </details>
                  </div>
                )}
              </article>
            ))
          )}
        </section>

        {mayWrite && (
          <form action={templateAction} className="admin-card grid content-start gap-4" id="template-form">
            <input type="hidden" name="op" value="save" />
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <h2 className="h4">{editing ? `Edit “${editing.name}”` : "New template"}</h2>
            <div className="field">
              <label htmlFor="t-name">Name</label>
              <input id="t-name" name="name" className="input" maxLength={60} required defaultValue={editing?.name ?? ""} placeholder="e.g. Ask for the VIN" />
              <p className="field__hint">Only the team sees the name.</p>
            </div>
            <div className="field">
              <label htmlFor="t-subject">Subject line</label>
              <input id="t-subject" name="subject" className="input" maxLength={160} required defaultValue={editing?.subject ?? ""} />
            </div>
            <div className="field">
              <label htmlFor="t-body">Text</label>
              <textarea id="t-body" name="body" className="textarea" rows={10} maxLength={4000} required defaultValue={editing?.body ?? ""} aria-describedby="t-hint" />
              <p className="field__hint" id="t-hint">
                These are filled in when the template is picked: {TEMPLATE_FIELDS.map((f) => `{${f}}`).join(", ")} (the customer&apos;s name, the reference of the enquiry or order,
                the engine). A message that still holds one of them cannot be sent.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button className="btn" type="submit">
                {editing ? "Save changes" : "Add the template"}
              </button>
              {editing && (
                <a className="btn btn--secondary" href="/admin/templates">
                  Stop editing
                </a>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
