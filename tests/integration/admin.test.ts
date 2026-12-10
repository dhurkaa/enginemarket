// The admin as a team tool, against a real database engine: PGlite in memory by default, PostgreSQL when
// TEST_DATABASE_URL is set. Lists that sort and page, the price sheet, saved views, assignment, replies to
// customers, the figures on the overview and the audit log.
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db";

let db: Db;
let n = 0;
const uniq = () => `${Date.now()}-${++n}`;

async function staff(name: string, role = "sales") {
  const email = `${name.toLowerCase()}.${uniq()}@shop.example`;
  const { rows } = await db.query<{ id: string }>("insert into admin_users (email, name, password_hash, role) values ($1, $2, 'x', $3) returning id", [email, name, role]);
  return { id: String(rows[0].id), email, name };
}

async function enquiry(over: Record<string, unknown> = {}) {
  const { intakeLead } = await import("@/lib/leads/service");
  const { leadSchemas } = await import("@/lib/validation");
  const input = leadSchemas.contact.parse({
    kind: "contact",
    topic: "general",
    name: "Jana Nováková",
    email: `jana.${uniq()}@garage.example`,
    phone: "",
    message: "Do you have this engine?",
    consent: true,
    website: "",
    startedAt: Date.now() - 60_000,
    ...over,
  });
  const r = await intakeLead(input, { ip: `203.0.113.${(n % 200) + 1}`, userAgent: "vitest" });
  if (!r.ok) throw new Error("enquiry refused");
  const row = (await db.query<{ id: string; email: string }>("select id, email from leads where ref = $1", [r.ref])).rows[0];
  return { id: String(row.id), ref: r.ref, email: row.email };
}

beforeAll(async () => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  db = await (await import("@/lib/db")).getDb();
});

describe("the inventory list", () => {
  it("pages through every listing once, in the order asked for", async () => {
    const { pageEnginesForAdmin, listEnginesForAdmin } = await import("@/lib/inventory/repo");
    const all = await listEnginesForAdmin({});
    expect(all.length).toBeGreaterThan(10);
    const seen: string[] = [];
    const first = await pageEnginesForAdmin({ sort: "code", dir: "asc" }, 1, 7);
    expect(first).toMatchObject({ total: all.length, page: 1, pageSize: 7, pages: Math.ceil(all.length / 7) });
    for (let p = 1; p <= first.pages; p++) seen.push(...(await pageEnginesForAdmin({ sort: "code", dir: "asc" }, p, 7)).items.map((e) => e.id));
    expect(seen).toHaveLength(all.length);
    expect(new Set(seen).size).toBe(all.length);
    const codes = (await pageEnginesForAdmin({ sort: "code", dir: "asc" }, 1, 500)).items.map((e) => e.code);
    expect(codes).toEqual([...codes].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
    const back = (await pageEnginesForAdmin({ sort: "code", dir: "desc" }, 1, 500)).items.map((e) => e.code);
    expect(back).toEqual([...codes].reverse());
    // A page past the end is the last page; nonsense is page one.
    expect((await pageEnginesForAdmin({}, 999, 7)).page).toBe(first.pages);
    expect((await pageEnginesForAdmin({}, Number.NaN, 7)).page).toBe(1);
  });

  it("orders by price with unpriced listings last either way, and filters by stock and publication", async () => {
    const { pageEnginesForAdmin } = await import("@/lib/inventory/repo");
    await db.query("update engines set price_mode = 'fixed', price_eur = 300 where id = 'em-0002'");
    await db.query("update engines set price_mode = 'fixed', price_eur = 100 where id = 'em-0004'");
    for (const dir of ["asc", "desc"] as const) {
      const items = (await pageEnginesForAdmin({ sort: "price", dir }, 1, 500)).items;
      const priced = items.filter((e) => e.price.amountEur != null).map((e) => e.price.amountEur!);
      expect(priced.length).toBeGreaterThanOrEqual(2);
      expect(priced).toEqual([...priced].sort((a, b) => (dir === "asc" ? a - b : b - a)));
      // Every priced listing comes before the first unpriced one.
      expect(items.findIndex((e) => e.price.amountEur == null)).toBe(priced.length);
    }
    await db.query("update engines set price_mode = 'on_request', price_eur = null where id in ('em-0002','em-0004')");
    const drafts = await pageEnginesForAdmin({ publication: "draft" }, 1, 500);
    expect(drafts.items.length).toBeGreaterThan(0);
    expect(drafts.items.every((e) => e.publication === "draft")).toBe(true);
    await db.query("update engines set stock_status = 'unavailable' where id = 'em-0005'");
    expect((await pageEnginesForAdmin({ stock: "unavailable" }, 1, 500)).items.map((e) => e.id)).toEqual(["em-0005"]);
    await db.query("update engines set stock_status = 'on_request' where id = 'em-0005'");
    expect((await pageEnginesForAdmin({ q: "em-0005" }, 1, 500)).items.map((e) => e.id)).toEqual(["em-0005"]);
  });
});

describe("the price sheet in the admin", () => {
  const sheet = (rows: string[]) => ["id;price_eur;in_stock;vat_included;vat_rate_percent", ...rows].join("\r\n");
  const price = async (id: string) =>
    (
      await db.query<{ price_mode: string; price_eur: number | null; stock_status: string; field_status: Record<string, string> }>(
        "select price_mode, price_eur, stock_status, field_status from engines where id = $1",
        [id],
      )
    ).rows[0];

  it("first shows what a sheet would change and writes nothing; then applies exactly that, with an audit entry per listing", async () => {
    const { importPriceSheet } = await import("@/lib/inventory/price-import");
    await db.query("update engines set price_mode = 'on_request', price_eur = null, stock_status = 'on_request' where id in ('em-0019','em-0020')");
    // em-0006 stands for "a listing that is not published": make it one, whatever an earlier test file left.
    const was6 = (await db.query<{ publication: string }>("select publication from engines where id = 'em-0006'")).rows[0].publication;
    await db.query("update engines set publication = 'draft' where id = 'em-0006'");
    const text = sheet(["em-0019;1 845,50;yes;yes;23", "em-0020;;yes;yes;23", "em-0006;500;yes;yes;23", "em-9999;500;yes;yes;23", "em-0019;999;yes;yes;23"]);

    const preview = await importPriceSheet(text, "ana@shop.example", false);
    expect(preview).toMatchObject({ changes: 1, refused: 3, empty: 1, applied: false });
    expect(preview.lines.map((l) => [l.id, l.outcome])).toEqual([
      ["em-0019", "change"],
      ["em-0020", "empty"],
      ["em-0006", "refused"],
      ["em-9999", "refused"],
      ["em-0019", "refused"],
    ]);
    expect(preview.lines[2].text).toMatch(/not published/);
    expect(preview.lines[3].text).toContain("no such listing");
    expect(preview.lines[4].text).toContain("in the sheet twice");
    expect(await price("em-0019")).toMatchObject({ price_mode: "on_request", price_eur: null });

    const before = (await db.query<{ n: number }>("select count(*)::int as n from audit_log where action = 'engine.price_import'")).rows[0].n;
    const applied = await importPriceSheet(text, "ana@shop.example", true);
    expect(applied).toMatchObject({ changes: 1, applied: true });
    const now = await price("em-0019");
    expect(Number(now.price_eur)).toBe(1845.5);
    expect(now).toMatchObject({ price_mode: "fixed", stock_status: "available" });
    expect(now.field_status).toMatchObject({ price: "verified", vat: "verified" });
    expect(await price("em-0020")).toMatchObject({ price_mode: "on_request", price_eur: null });
    const logged = await db.query<{ actor: string; entity_id: string; data: { before: { priceEur: unknown }; after: { priceEur: number } } }>(
      "select actor, entity_id, data from audit_log where action = 'engine.price_import' order by id desc limit 1",
    );
    expect((await db.query<{ n: number }>("select count(*)::int as n from audit_log where action = 'engine.price_import'")).rows[0].n).toBe(before + 1);
    expect(logged.rows[0]).toMatchObject({ actor: "ana@shop.example", entity_id: "em-0019", data: { before: { priceEur: null }, after: { priceEur: 1845.5 } } });
    await db.query(
      "update engines set price_mode = 'on_request', price_eur = null, stock_status = 'on_request', field_status = field_status - 'price' - 'vat' where id = 'em-0019'",
    );
    await db.query("update engines set publication = $1 where id = 'em-0006'", [was6]);
  });

  it("a unit held by an order is not touched, and a sheet that cannot be read is refused whole", async () => {
    const { importPriceSheet, SheetError } = await import("@/lib/inventory/price-import");
    // Whatever price and stock state em-0021 has (an earlier test file may have sold it), a held unit keeps them.
    const was21 = await price("em-0021");
    await db.query("update engines set stock_status = 'reserved' where id = 'em-0021'");
    const held = await importPriceSheet(sheet(["em-0021;700;yes;yes;23"]), "ana@shop.example", true);
    expect(held).toMatchObject({ changes: 0, refused: 1, applied: false });
    expect(held.lines[0].text).toContain("unit is reserved");
    const after21 = await price("em-0021");
    expect(after21.price_eur).toEqual(was21.price_eur);
    expect(after21.price_mode).toBe(was21.price_mode);
    await db.query("update engines set stock_status = $1 where id = 'em-0021'", [was21.stock_status]);

    await expect(importPriceSheet("", "ana@shop.example", false)).rejects.toBeInstanceOf(SheetError);
    await expect(importPriceSheet("id;price_eur\n", "ana@shop.example", false)).rejects.toThrow(/no rows/);
    await expect(importPriceSheet("name;cost\nx;1", "ana@shop.example", false)).rejects.toThrow(/"id" and "price_eur"/);
    await expect(importPriceSheet(`id;price_eur\n${"em-0001;1\n".repeat(2001)}`, "ana@shop.example", false)).rejects.toThrow(/at most 2000/);
    await expect(importPriceSheet(`id;price_eur\n${"x".repeat(600 * 1024)}`, "ana@shop.example", false)).rejects.toThrow(/512 KB/);
  });
});

describe("saved views", () => {
  it("belong to the person who saved them, replace by name, and stop at twenty", async () => {
    const { saveFilter, listSavedFilters, deleteFilter, MAX_VIEWS } = await import("@/lib/admin/saved-filters");
    const ana = await staff("Ana");
    const ben = await staff("Ben");
    expect(await saveFilter(ana.id, "inventory", "  Published,  no price ", "publication=published&page=4&junk=1")).toBe("saved");
    expect(await saveFilter(ana.id, "inventory", "Drafts", "publication=draft")).toBe("saved");
    expect(await saveFilter(ana.id, "orders", "Mine", "assigned=me")).toBe("saved");
    expect(await listSavedFilters(ana.id, "inventory")).toMatchObject([
      { name: "Drafts", query: "publication=draft" },
      { name: "Published, no price", query: "publication=published" },
    ]);
    expect(await listSavedFilters(ben.id, "inventory")).toEqual([]);
    // The same name again, in any case, replaces the view.
    expect(await saveFilter(ana.id, "inventory", "drafts", "publication=draft&flagged=1")).toBe("saved");
    expect((await listSavedFilters(ana.id, "inventory")).map((v) => [v.name, v.query])).toEqual([
      ["drafts", "publication=draft&flagged=1"],
      ["Published, no price", "publication=published"],
    ]);
    expect(await saveFilter(ana.id, "inventory", "", "publication=draft")).toBe("name");
    expect(await saveFilter(ana.id, "inventory", "Nothing", "page=2&junk=1")).toBe("empty");

    // Someone else cannot remove it; its owner can.
    const [drafts] = await listSavedFilters(ana.id, "inventory");
    await deleteFilter(ben.id, drafts.id);
    expect(await listSavedFilters(ana.id, "inventory")).toHaveLength(2);
    await deleteFilter(ana.id, drafts.id);
    await deleteFilter(ana.id, "not-an-id");
    expect((await listSavedFilters(ana.id, "inventory")).map((v) => v.name)).toEqual(["Published, no price"]);

    for (let i = 0; i < MAX_VIEWS - 1; i++) expect(await saveFilter(ana.id, "inventory", `View ${i}`, `q=v${i}`)).toBe("saved");
    expect(await saveFilter(ana.id, "inventory", "One too many", "q=x")).toBe("full");
    expect(await saveFilter(ana.id, "inventory", "View 3", "q=changed")).toBe("saved");
  });
});

describe("assignment", () => {
  it("gives an enquiry to a person, shows in the list filter, and is written to the audit log with both names", async () => {
    const { assign, listStaff } = await import("@/lib/admin/team");
    const { listLeads, getLead } = await import("@/lib/leads/service");
    const { auditFor } = await import("@/lib/admin/audit");
    const ana = await staff("Ana");
    const ben = await staff("Ben");
    const a = await enquiry();
    const b = await enquiry();
    expect((await listStaff()).map((s) => s.id)).toEqual(expect.arrayContaining([ana.id, ben.id]));

    expect(await assign("lead", a.id, ana.id, "boss@shop.example")).toBe(true);
    expect((await getLead(a.id))!.lead.assignedTo).toBe(ana.id);
    expect((await listLeads({ assigned: ana.id })).items.map((l) => l.id)).toEqual([a.id]);
    const nobody = (await listLeads({ assigned: "none" })).items.map((l) => l.id);
    expect(nobody).toContain(b.id);
    expect(nobody).not.toContain(a.id);

    expect(await assign("lead", a.id, ben.id, "boss@shop.example")).toBe(true);
    // The same person again changes nothing and writes nothing.
    expect(await assign("lead", a.id, ben.id, "boss@shop.example")).toBe(true);
    expect(await assign("lead", a.id, null, "ben@shop.example")).toBe(true);
    expect((await auditFor("lead", a.id)).map((r) => [r.action, r.actor, r.data])).toEqual([
      ["lead.assign", "boss@shop.example", { from: null, to: "Ana" }],
      ["lead.assign", "boss@shop.example", { from: "Ana", to: "Ben" }],
      ["lead.assign", "ben@shop.example", { from: "Ben", to: null }],
    ]);

    // A person or a record that does not exist is refused, and nothing changes.
    expect(await assign("lead", a.id, "00000000-0000-4000-8000-000000000000", "boss@shop.example")).toBe(false);
    expect(await assign("lead", "00000000-0000-4000-8000-000000000000", ana.id, "boss@shop.example")).toBe(false);
    expect(await assign("lead", "nonsense", ana.id, "boss@shop.example")).toBe(false);
    expect((await getLead(a.id))!.lead.assignedTo).toBeNull();
  });

  it("a record of someone who left is unassigned, not lost", async () => {
    const { assign } = await import("@/lib/admin/team");
    const { getLead } = await import("@/lib/leads/service");
    const gone = await staff("Leaver");
    const a = await enquiry();
    await assign("lead", a.id, gone.id, "boss@shop.example");
    await db.query("delete from admin_users where id = $1", [gone.id]);
    expect((await getLead(a.id))!.lead.assignedTo).toBeNull();
  });
});

describe("reply templates and writing to a customer", () => {
  it("a template has a unique name, can be changed and deleted, and every change is logged", async () => {
    const { saveTemplate, listTemplates, deleteTemplate } = await import("@/lib/admin/team");
    const name = `Ask for the VIN ${uniq()}`;
    expect(await saveTemplate({ name, subject: "Your enquiry {ref}", body: "Hello {name},\r\nplease send the VIN." }, "ana@shop.example")).toBeNull();
    expect(await saveTemplate({ name: name.toUpperCase(), subject: "x", body: "y" }, "ana@shop.example")).toBe("taken");
    expect(await saveTemplate({ name: "", subject: "x", body: "y" }, "ana@shop.example")).toBe("name");
    expect(await saveTemplate({ name: "n", subject: " ", body: "y" }, "ana@shop.example")).toBe("subject");
    expect(await saveTemplate({ name: "n", subject: "x", body: "\n " }, "ana@shop.example")).toBe("body");
    const t = (await listTemplates()).find((x) => x.name === name)!;
    expect(t).toMatchObject({ subject: "Your enquiry {ref}", body: "Hello {name},\nplease send the VIN.", updatedBy: "ana@shop.example" });
    expect(await saveTemplate({ id: t.id, name, subject: "About {engine}", body: "New text" }, "ben@shop.example")).toBeNull();
    expect((await listTemplates()).find((x) => x.id === t.id)).toMatchObject({ subject: "About {engine}", body: "New text", updatedBy: "ben@shop.example" });
    await deleteTemplate(t.id, "ben@shop.example");
    expect((await listTemplates()).some((x) => x.id === t.id)).toBe(false);
    const log = await db.query<{ action: string }>("select action from audit_log where entity = 'template' and (entity_id = $1 or data->>'name' = $2) order by id", [t.id, name]);
    expect(log.rows.map((r) => r.action)).toEqual(["template.create", "template.update", "template.delete"]);
  });

  it("a reply from an enquiry is queued as a mail, kept with the enquiry, and marks a new enquiry as contacted", async () => {
    const { sendMessage } = await import("@/lib/admin/team");
    const { getLead } = await import("@/lib/leads/service");
    const a = await enquiry();
    expect((await getLead(a.id))!.lead.status).toBe("new");
    expect(await sendMessage("lead", a.id, { subject: "  Your   enquiry ", body: "Hello Jana,\r\n\r\nplease send the VIN." }, "ana@shop.example")).toBeNull();

    const mail = (
      await db.query<{ id: string; to_addr: string; subject: string; body: string; audience: string; status: string; reply_to: string | null }>(
        "select id, to_addr, subject, body, audience, status, reply_to from mail_outbox where entity = 'lead' and entity_id = $1 and kind = 'reply'",
        [a.id],
      )
    ).rows;
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ to_addr: a.email, audience: "customer", subject: "EngineMarket: Your enquiry" });
    expect(mail[0].body).toBe("Hello Jana,\n\nplease send the VIN.\n\nEngineMarket · https://enginemarket.test");
    // No mail provider in tests: recorded as not sent, on the reply itself, not on the enquiry's own notices.
    expect(mail[0].status).toBe("skipped");

    const after = (await getLead(a.id))!;
    expect(after.lead.status).toBe("contacted");
    expect(after.events.map((e) => [e.from, e.to, e.actor])).toEqual([["new", "contacted", "ana@shop.example"]]);
    const reply = after.notes.find((x) => x.kind === "reply")!;
    expect(reply).toMatchObject({ author: "ana@shop.example", subject: "Your enquiry", body: "Hello Jana,\n\nplease send the VIN." });
    expect(reply.delivery).toMatchObject({ delivered: false, mode: "console" });
    expect(Object.keys(after.lead.notify).sort()).toEqual(["business", "customer"]);

    // A second reply does not move the status again.
    expect(await sendMessage("lead", a.id, { subject: "Again", body: "One more thing." }, "ben@shop.example")).toBeNull();
    const twice = (await getLead(a.id))!;
    expect(twice.events).toHaveLength(1);
    expect(twice.notes.filter((x) => x.kind === "reply")).toHaveLength(2);
  });

  it("refuses a message with an unfilled placeholder, an empty one, and one to a customer whose data was removed", async () => {
    const { sendMessage } = await import("@/lib/admin/team");
    const a = await enquiry();
    const count = async () =>
      (await db.query<{ n: number }>("select count(*)::int as n from mail_outbox where entity = 'lead' and entity_id = $1 and kind = 'reply'", [a.id])).rows[0].n;
    expect(await sendMessage("lead", a.id, { subject: "Hello {name}", body: "Text" }, "ana@shop.example")).toBe("unfilled");
    expect(await sendMessage("lead", a.id, { subject: "Hello", body: "About {engine}" }, "ana@shop.example")).toBe("unfilled");
    expect(await sendMessage("lead", a.id, { subject: " ", body: "Text" }, "ana@shop.example")).toBe("subject");
    expect(await sendMessage("lead", a.id, { subject: "Hello", body: "  \n" }, "ana@shop.example")).toBe("body");
    expect(await sendMessage("lead", "00000000-0000-4000-8000-000000000000", { subject: "Hello", body: "Text" }, "ana@shop.example")).toBe("not_found");
    await db.query("update leads set erased_at = now() where id = $1", [a.id]);
    expect(await sendMessage("lead", a.id, { subject: "Hello", body: "Text" }, "ana@shop.example")).toBe("erased");
    expect(await count()).toBe(0);
  });
});

describe("orders in the team's hands", () => {
  async function order(email: string) {
    const ref = `EM-${Math.floor(Math.random() * 0xffffffff)
      .toString(16)
      .toUpperCase()
      .padStart(8, "0")}`;
    const { rows } = await db.query<{ id: string }>(
      `insert into orders (ref, token_hash, token_enc, status, customer_type, name, email, phone, ship_name, ship_street, ship_postcode, ship_town, ship_country,
                           items_gross_cents, items_vat_cents, payment_method)
       values ($1, 'h', '', 'awaiting_payment', 'private', 'Jana Nováková', $2, '', 'Jana', 'S 1', '1', 'T', 'SK', 100000, 18699, 'bank_transfer') returning id`,
      [ref, email],
    );
    return { id: String(rows[0].id), ref };
  }

  it("an order can be given to a person and found by them; a message to its customer stays in its history", async () => {
    const { assign, sendMessage } = await import("@/lib/admin/team");
    const { listOrders, getOrderById } = await import("@/lib/orders/service");
    const { orderTimeline } = await import("@/lib/admin/timeline");
    const { auditFor } = await import("@/lib/admin/audit");
    const ana = await staff("Ana");
    const email = `buyer.${uniq()}@garage.example`;
    const o = await order(email);
    const other = await order(`other.${uniq()}@garage.example`);

    expect(await assign("order", o.id, ana.id, "boss@shop.example")).toBe(true);
    expect((await listOrders({ assigned: ana.id })).map((x) => x.id)).toEqual([o.id]);
    const unassigned = (await listOrders({ assigned: "none" })).map((x) => x.id);
    expect(unassigned).toContain(other.id);
    expect(unassigned).not.toContain(o.id);
    expect((await getOrderById(o.id))!.assigned_to).toBe(ana.id);

    expect(await sendMessage("order", o.id, { subject: "Dispatch on Friday", body: "We ship on Friday." }, "ana@shop.example")).toBeNull();
    const full = (await getOrderById(o.id))!;
    const message = full.events.find((e) => e.type === "message")!;
    expect(message).toMatchObject({ actor: "ana@shop.example", data: { subject: "Dispatch on Friday", body: "We ship on Friday." } });
    // What happened to the mail is recorded next to it, as for every order mail.
    expect(full.events.find((e) => e.type === "mail_message")!.data).toMatchObject({ customer: { delivered: false, mode: "console" } });
    const mail = (
      await db.query<{ to_addr: string; subject: string }>("select to_addr, subject from mail_outbox where entity = 'order' and entity_id = $1 and kind = 'message'", [o.id])
    ).rows;
    expect(mail).toEqual([{ to_addr: email, subject: "EngineMarket: Dispatch on Friday" }]);

    const story = orderTimeline(full.events, await auditFor("order", o.id)).map((i) => i.title);
    expect(story).toEqual(["Assigned to Ana", "Message to the customer: Dispatch on Friday", "Mail to the customer: message from the team"]);

    // Erasing the customer's data takes the message's words with it.
    await db.query("update order_events set data = data - 'note' - 'reason' - 'subject' - 'body' where order_id = $1", [o.id]);
    expect((await getOrderById(o.id))!.events.find((e) => e.type === "message")!.data).toEqual({});
  });
});

describe("figures on the overview", () => {
  it("count what the database holds: weeks, enquiries that led to an order, time to first response, stock age", async () => {
    const { getFigures, WEEKS, weekStart } = await import("@/lib/admin/figures");
    const { setLeadStatus } = await import("@/lib/leads/service");
    const before = await getFigures();
    expect(before.weeks).toHaveLength(WEEKS);
    expect(before.weeks[WEEKS - 1].start).toBe(weekStart(new Date()));

    // Three enquiries: one answered after two hours and won, one answered after ten hours, one still waiting.
    const [a, b, c] = [await enquiry(), await enquiry(), await enquiry()];
    await db.query("update leads set created_at = now() - interval '12 hours' where id = any($1::uuid[])", [[a.id, b.id, c.id]]);
    await setLeadStatus(a.id, "contacted", "ana@shop.example");
    await db.query("update lead_events set created_at = (select created_at from leads where id = $1) + interval '2 hours' where lead_id = $1", [a.id]);
    await setLeadStatus(a.id, "won", "ana@shop.example");
    await setLeadStatus(b.id, "quoted", "ana@shop.example");
    await db.query("update lead_events set created_at = (select created_at from leads where id = $1) + interval '10 hours' where lead_id = $1", [b.id]);

    const f = await getFigures();
    expect(f.weeks.reduce((s, w) => s + w.enquiries, 0) - before.weeks.reduce((s, w) => s + w.enquiries, 0)).toBe(3);
    expect(f.conversion.enquiries - before.conversion.enquiries).toBe(3);
    expect(f.conversion.converted - before.conversion.converted).toBe(1);
    expect(f.conversion.rate).toBeCloseTo(f.conversion.converted / f.conversion.enquiries, 10);
    expect(f.firstReply.answered - before.firstReply.answered).toBe(2);
    expect(f.firstReply.waiting - before.firstReply.waiting).toBe(1);
    const within = (label: string, x = f) => x.firstReply.buckets.find((k) => k.label === label)!.n;
    expect(within("within 4 hours") - within("within 4 hours", before)).toBe(1);
    expect(within("within 24 hours") - within("within 24 hours", before)).toBe(1);
    expect(f.firstReply.buckets.reduce((s, k) => s + k.n, 0)).toBe(f.firstReply.answered);
    expect(f.firstReply.medianHours).not.toBeNull();

    // Spam is in none of it.
    const spam = await enquiry();
    await setLeadStatus(spam.id, "spam", "ana@shop.example");
    const g = await getFigures();
    expect(g.conversion.enquiries).toBe(f.conversion.enquiries);
    expect(g.firstReply.answered).toBe(f.firstReply.answered);

    // Stock age: every listing on sale is in exactly one group, and the median is among them.
    expect(g.stockAge.buckets.reduce((s, k) => s + k.n, 0)).toBe(g.stockAge.listings);
    await db.query("update engines set published_at = now() - interval '200 days' where id = 'em-0001'");
    const aged = await getFigures();
    expect(aged.stockAge.buckets.find((k) => k.label === "over 180 days")!.n).toBe(g.stockAge.buckets.find((k) => k.label === "over 180 days")!.n + 1);
    await db.query("update engines set published_at = now() where id = 'em-0001'");
  });

  it("an enquiry counts as leading to an order when the same address orders afterwards, and money is net of refunds by week", async () => {
    const { getFigures, weekStart } = await import("@/lib/admin/figures");
    const a = await enquiry();
    const before = await getFigures();
    const order = await db.query<{ id: string }>(
      `insert into orders (ref, token_hash, token_enc, status, customer_type, name, email, phone, ship_name, ship_street, ship_postcode, ship_town, ship_country,
                           items_gross_cents, items_vat_cents, payment_method, created_at)
       values ($1, 'h', '', 'awaiting_payment', 'private', 'Jana', $2, '', 'Jana', 'S 1', '1', 'T', 'SK', 100000, 18699, 'card', now() + interval '1 minute') returning id`,
      [`EM-${(Date.now() % 0xffffffff).toString(16).toUpperCase().padStart(8, "0")}`, a.email.toUpperCase()],
    );
    await db.query("insert into payments (order_id, provider, provider_ref, status, amount_cents) values ($1, 'sandbox', $2, 'succeeded', 100000)", [
      order.rows[0].id,
      `fig-${uniq()}`,
    ]);
    const f = await getFigures();
    expect(f.conversion.converted - before.conversion.converted).toBe(1);
    const week = (x: typeof f) => x.weeks.find((w) => w.start === weekStart(new Date()))!;
    expect(week(f).netCents - week(before).netCents).toBe(100000);
    expect(week(f).orders - week(before).orders).toBe(1);
    const pay = (await db.query<{ id: string }>("select id from payments where order_id = $1", [order.rows[0].id])).rows[0].id;
    await db.query("insert into refunds (order_id, payment_id, amount_cents, status, actor) values ($1, $2, 30000, 'succeeded', 'test')", [order.rows[0].id, pay]);
    expect(week(await getFigures()).netCents - week(before).netCents).toBe(70000);
  });
});

describe("the audit log", () => {
  it("is read newest first, by who, what, which record and when, a page at a time", async () => {
    const { listAudit, auditFacets, AUDIT_PAGE_SIZE } = await import("@/lib/admin/audit");
    const { audit } = await import("@/lib/db");
    const who = `auditor.${uniq()}@shop.example`;
    for (let i = 0; i < AUDIT_PAGE_SIZE + 5; i++) await audit(who, i % 2 ? "probe.even" : "probe.odd", "probe", `rec-${i}`, { i });
    const all = await listAudit({ actor: who });
    expect(all).toMatchObject({ total: AUDIT_PAGE_SIZE + 5, page: 1, pages: 2 });
    expect(all.items).toHaveLength(AUDIT_PAGE_SIZE);
    expect(all.items[0]).toMatchObject({ actor: who, entity: "probe", entityId: `rec-${AUDIT_PAGE_SIZE + 4}`, data: { i: AUDIT_PAGE_SIZE + 4 } });
    const second = await listAudit({ actor: who }, 2);
    expect(second.items).toHaveLength(5);
    expect(second.items[4].entityId).toBe("rec-0");
    expect((await listAudit({ actor: who }, 99)).page).toBe(2);

    expect((await listAudit({ actor: who, action: "probe.odd" })).total).toBe(Math.ceil((AUDIT_PAGE_SIZE + 5) / 2));
    expect((await listAudit({ actor: who, action: "probe." })).total).toBe(AUDIT_PAGE_SIZE + 5);
    expect((await listAudit({ actor: who, action: "prob" })).total).toBe(0);
    expect((await listAudit({ actor: who, q: "REC-12" })).items.map((r) => r.entityId)).toEqual(["rec-12"]);
    // A wildcard typed into the search is looked for as itself.
    expect((await listAudit({ actor: who, q: "rec-%" })).total).toBe(0);
    expect((await listAudit({ actor: who, entity: "order" })).total).toBe(0);
    expect((await listAudit({ actor: who, days: 1 })).total).toBe(AUDIT_PAGE_SIZE + 5);
    await db.query("update audit_log set at = now() - interval '3 days' where actor = $1 and entity_id = 'rec-0'", [who]);
    expect((await listAudit({ actor: who, days: 1 })).total).toBe(AUDIT_PAGE_SIZE + 4);

    const facets = await auditFacets();
    expect(facets.entities).toContain("probe");
    expect(facets.groups).toContain("probe.");
    expect(facets.actors.length).toBeGreaterThan(0);
  });
});
