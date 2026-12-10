import "server-only";
import { site } from "@/config/site";
import { audit, getDb } from "@/lib/db";
import { deliverOutbox, enqueueMail } from "@/lib/outbox";
import { getSettings } from "@/lib/settings";

// Working as a team in the admin: who a record belongs to, the texts the team reuses, and writing to a
// customer from the record so that what was said stays with it.

export interface Staff {
  id: string;
  name: string;
  email: string;
  role: string;
}

/** Members of staff who can sign in, for the "assigned to" lists. */
export async function listStaff(): Promise<Staff[]> {
  const db = await getDb();
  const { rows } = await db.query<Staff>("select id, name, email, role from admin_users where disabled = false order by lower(coalesce(nullif(name, ''), email))");
  return rows.map((r) => ({ id: String(r.id), name: r.name, email: r.email, role: r.role }));
}

export const staffLabel = (s: Pick<Staff, "name" | "email">) => s.name.trim() || s.email;

export type Assignable = "order" | "lead";
const TABLE: Record<Assignable, string> = { order: "orders", lead: "leads" };

/**
 * Gives a record to a member of staff, or to nobody. Recorded in the audit log with both names, where the
 * record's timeline reads it. Returns false when the record or the person does not exist.
 */
export async function assign(entity: Assignable, id: string, userId: string | null, actor: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/.test(id) || (userId !== null && !/^[0-9a-f-]{36}$/.test(userId))) return false;
  const db = await getDb();
  const changed = await db.transaction(async (tx) => {
    const cur = await tx.query<{ assigned_to: string | null }>(`select assigned_to from ${TABLE[entity]} where id = $1 for update`, [id]);
    if (!cur.rows.length) return null;
    const before = cur.rows[0].assigned_to ? String(cur.rows[0].assigned_to) : null;
    if (before === userId) return { same: true as const };
    const people = await tx.query<Staff>("select id, name, email, role from admin_users where id = any($1::uuid[])", [[before, userId].filter(Boolean)]);
    const who = (uid: string | null) => {
      const p = people.rows.find((r) => String(r.id) === uid);
      return p ? staffLabel(p) : null;
    };
    if (userId && !people.rows.some((r) => String(r.id) === userId)) return null;
    await tx.query(`update ${TABLE[entity]} set assigned_to = $2, updated_at = now() where id = $1`, [id, userId]);
    return { same: false as const, from: who(before), to: who(userId) };
  });
  if (!changed) return false;
  if (!changed.same) await audit(actor, `${entity}.assign`, entity, id, { from: changed.from, to: changed.to });
  return true;
}

// --- Reply templates ---------------------------------------------------------------------------------------------

export interface ReplyTemplate {
  id: string;
  name: string;
  subject: string;
  body: string;
  updatedBy: string;
  updatedAt: string;
}

export async function listTemplates(): Promise<ReplyTemplate[]> {
  const db = await getDb();
  const { rows } = await db.query<Record<string, unknown>>("select id, name, subject, body, updated_by, updated_at from reply_templates order by lower(name)");
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    subject: String(r.subject),
    body: String(r.body),
    updatedBy: String(r.updated_by),
    updatedAt: new Date(r.updated_at as string).toISOString(),
  }));
}

export type TemplateProblem = "name" | "subject" | "body" | "taken";

export async function saveTemplate(input: { id?: string; name: string; subject: string; body: string }, actor: string): Promise<TemplateProblem | null> {
  const name = input.name.trim().replace(/\s+/g, " ").slice(0, 60);
  const subject = input.subject.trim().slice(0, 160);
  const body = input.body.replace(/\r\n?/g, "\n").trim().slice(0, 4000);
  if (!name) return "name";
  if (!subject) return "subject";
  if (!body) return "body";
  const db = await getDb();
  const id = input.id && /^[0-9a-f-]{36}$/.test(input.id) ? input.id : null;
  const clash = await db.query("select 1 from reply_templates where lower(name) = lower($1) and ($2::uuid is null or id <> $2::uuid)", [name, id]);
  if (clash.rows.length) return "taken";
  if (id) await db.query("update reply_templates set name = $2, subject = $3, body = $4, updated_by = $5, updated_at = now() where id = $1", [id, name, subject, body, actor]);
  else await db.query("insert into reply_templates (name, subject, body, updated_by) values ($1, $2, $3, $4)", [name, subject, body, actor]);
  await audit(actor, id ? "template.update" : "template.create", "template", id, { name });
  return null;
}

export async function deleteTemplate(id: string, actor: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return;
  const db = await getDb();
  const gone = await db.query<{ name: string }>("delete from reply_templates where id = $1 returning name", [id]);
  if (gone.rows.length) await audit(actor, "template.delete", "template", id, { name: gone.rows[0].name });
}

/** The words a template may hold in braces, and what each stands for. */
export const TEMPLATE_FIELDS = ["name", "ref", "engine"] as const;

/** Fills {name}, {ref} and {engine}; an unknown word in braces is left as written, so nothing vanishes silently. */
export function fillTemplate(text: string, values: Partial<Record<(typeof TEMPLATE_FIELDS)[number], string | null>>): string {
  return text.replace(/\{(name|ref|engine)\}/g, (whole, key: (typeof TEMPLATE_FIELDS)[number]) => values[key]?.trim() || whole);
}

// --- Writing to the customer from a record --------------------------------------------------------------------------

export type MessageProblem = "subject" | "body" | "not_found" | "erased" | "unfilled";

/**
 * Sends a message a member of staff wrote to the customer of an enquiry or an order. It goes through the
 * mail outbox like every other mail, and a copy stays with the record: as a reply among an enquiry's notes,
 * as an entry in an order's history. A first reply moves a new enquiry to "contacted".
 * Text still holding a {placeholder} is refused: a customer must never receive "{name}".
 */
export async function sendMessage(entity: Assignable, id: string, input: { subject: string; body: string }, actor: string): Promise<MessageProblem | null> {
  const subject = input.subject.trim().replace(/\s+/g, " ").slice(0, 160);
  const body = input.body.replace(/\r\n?/g, "\n").trim().slice(0, 6000);
  if (!subject) return "subject";
  if (!body) return "body";
  if (/\{(name|ref|engine)\}/.test(`${subject}\n${body}`)) return "unfilled";
  if (!/^[0-9a-f-]{36}$/.test(id)) return "not_found";
  const settings = await getSettings();
  const db = await getDb();
  const problem = await db.transaction(async (tx): Promise<MessageProblem | null> => {
    const cur = await tx.query<{ email: string; status: string; erased_at: unknown }>(`select email, status, erased_at from ${TABLE[entity]} where id = $1 for update`, [id]);
    if (!cur.rows.length) return "not_found";
    if (cur.rows[0].erased_at) return "erased";
    const text = [body, "", `${site.name} · ${site.url}`].join("\n");
    const mailId = await enqueueMail(tx, {
      entity,
      entityId: id,
      kind: entity === "lead" ? "reply" : "message",
      audience: "customer",
      to: cur.rows[0].email,
      replyTo: settings.contact.email || null,
      subject: `${site.name}: ${subject}`,
      text,
    });
    if (entity === "lead") {
      await tx.query("insert into lead_notes (lead_id, author, body, kind, subject, outbox_id) values ($1, $2, $3, 'reply', $4, $5)", [id, actor, body, subject, mailId]);
      if (cur.rows[0].status === "new") {
        await tx.query("update leads set status = 'contacted', updated_at = now() where id = $1", [id]);
        await tx.query("insert into lead_events (lead_id, actor, from_status, to_status) values ($1, $2, 'new', 'contacted')", [id, actor]);
      } else await tx.query("update leads set updated_at = now() where id = $1", [id]);
    } else {
      await tx.query("insert into order_events (order_id, actor, type, from_status, to_status, data) values ($1, $2, 'message', $3, $3, $4)", [
        id,
        actor,
        cur.rows[0].status,
        JSON.stringify({ subject, body }),
      ]);
    }
    return null;
  });
  if (problem) return problem;
  await audit(actor, `${entity}.message`, entity, id, { subject });
  await deliverOutbox();
  return null;
}
