import { describe, expect, it } from "vitest";
import { auditDetails, auditLink } from "@/lib/admin/audit";
import { bucket, durationWords, lastWeeks, median, weekStart } from "@/lib/admin/figures";
import { cleanQuery } from "@/lib/admin/saved-filters";
import { fillTemplate } from "@/lib/admin/team";
import { actorWords, leadTimeline, mailWords, orderTimeline } from "@/lib/admin/timeline";
import { COLUMNS, csvCell, parseEuro, parseSheet, planRow, sheetRow, toCsv, yesNo, type SheetEngine } from "@/lib/inventory/price-sheet.mjs";
import { can, ROLES } from "@/lib/permissions";
import { niceCeil } from "@/app/admin/(panel)/charts";

const engine = (over: Partial<SheetEngine> = {}): SheetEngine => ({
  id: "em-0001",
  slug: "b58b30b-bmw-em-0001",
  manufacturer: "BMW",
  engine_code: "B58B30B",
  listing_kind: "complete_engine",
  stock_status: "on_request",
  price_mode: "on_request",
  price_eur: null,
  vat_included: null,
  vat_rate: null,
  publication: "published",
  is_example: false,
  photos: 10,
  ...over,
});
const row = (over: Record<string, string> = {}) => ({ line: 2, id: "em-0001", price_eur: "4920", in_stock: "yes", vat_included: "yes", vat_rate_percent: "23", ...over });

describe("the price sheet", () => {
  it("reads sheets separated by semicolons, commas or tabs, with a byte order mark and quoted cells", () => {
    expect(parseSheet('﻿id;price_eur;note\r\nem-0001;4920;"a; b"\r\n\r\nem-0002;;\r\n')).toEqual([
      { line: 2, id: "em-0001", price_eur: "4920", note: "a; b" },
      { line: 3, id: "em-0002", price_eur: "", note: "" },
    ]);
    expect(parseSheet('ID,Price_EUR\nem-0001,"4,920.50"')[0]).toMatchObject({ id: "em-0001", price_eur: "4,920.50" });
    expect(parseSheet("id\tprice_eur\nem-0003\t100")[0]).toMatchObject({ id: "em-0003", price_eur: "100" });
    expect(parseSheet("")).toEqual([]);
    expect(parseSheet("id;price_eur\n")).toEqual([]);
  });

  it("reads euro amounts the ways people type them, and refuses what it cannot read", () => {
    for (const [text, value] of [
      ["4920", 4920],
      ["4 920,50", 4920.5],
      ["€ 4,920.50", 4920.5],
      ["4.920,5", 4920.5],
      ["4,920", 4920],
      ["4.920", 4920],
      ["0,07", 0.07],
      ["1'234.00 EUR", 1234],
    ] as const)
      expect(parseEuro(text), text).toBe(value);
    expect(parseEuro("")).toBeNull();
    expect(parseEuro("  ")).toBeNull();
    for (const bad of ["abc", "12,345,6", "-5", "1.2.3", "4920.123"]) expect(parseEuro(bad), bad).toBeNaN();
    expect(yesNo("Yes")).toBe(true);
    expect(yesNo("áno")).toBe(true);
    expect(yesNo("nein")).toBe(false);
    expect(yesNo("maybe")).toBeNull();
    expect(yesNo("")).toBeNull();
  });

  it("a complete row for a published listing gives it a verified price; the report says what changes", () => {
    const p = planRow(row(), engine());
    expect(p).toMatchObject({
      ok: true,
      change: { id: "em-0001", price: 4920, vatIncluded: true, rate: 0.23 },
      before: { priceMode: "on_request", priceEur: null, stock: "on_request" },
    });
    expect("line" in p && p.line).toBe("line 2 (em-0001) BMW B58B30B: price on request → €4920.00 (incl. 23 % VAT), in stock");
    const lot = planRow(row({ vat_included: "no", vat_rate_percent: "20,5" }), engine({ listing_kind: "components", price_mode: "fixed", price_eur: 1000 }));
    expect("line" in lot && lot.line).toBe(
      "line 2 (em-0001) BMW B58B30B: price €1000 → €4920.00 (plus 20.5 % VAT), in stock  [note: a lot of several parts (components) — one order buys all of it]",
    );
    expect(lot).toMatchObject({ change: { vatIncluded: false, rate: 0.205 } });
  });

  it("every other row is left alone, and says why", () => {
    const why = (r: ReturnType<typeof row>, e: SheetEngine | null) => {
      const p = planRow(r, e);
      return "line" in p ? [p.ok, p.line] : [null, "skipped"];
    };
    expect(planRow({ line: 5, id: "", price_eur: "100" }, null)).toEqual({ skip: true });
    expect(why(row({ price_eur: "" }), engine())).toEqual([false, 'line 2 (em-0001): no price, stays "price on request"']);
    expect(planRow(row({ price_eur: "" }), engine())).toMatchObject({ empty: true });
    expect(why(row(), null)).toEqual([false, "line 2 (em-0001): NOT CHANGED — no such listing"]);
    expect(why(row(), engine({ publication: "draft" }))[1]).toContain("listing is draft, not published");
    expect(why(row(), engine({ is_example: true }))[1]).toContain("listing is an example record, not published");
    expect(why(row({ price_eur: "abc" }), engine())[1]).toContain('price "abc" is not a number above 0');
    expect(why(row({ price_eur: "0" }), engine())[1]).toContain('price "0" is not a number above 0');
    expect(why(row({ in_stock: "no" }), engine())[1]).toContain("marked not in stock");
    expect(why(row({ in_stock: "" }), engine())[1]).toContain('in_stock "" must be yes');
    expect(why(row({ vat_included: "" }), engine())[1]).toContain('vat_included "" must be yes or no');
    expect(why(row({ vat_rate_percent: "" }), engine())[1]).toContain('vat_rate_percent "" must be a percentage such as 23');
    expect(why(row({ vat_rate_percent: "100" }), engine())[1]).toContain("must be a percentage");
    for (const held of ["reserved", "sold"]) expect(why(row(), engine({ stock_status: held }))[1]).toContain(`unit is ${held} (held by an order or sold): change it in the admin`);
    // Several problems are all named, so a row is fixed in one go.
    expect(why(row({ price_eur: "x", in_stock: "", vat_included: "?" }), engine())[1]).toMatch(/price "x".*; in_stock "".*; vat_included "\?"/);
  });

  it("a listing is written as one row of the sheet, and the sheet opens in a spreadsheet program", () => {
    expect(COLUMNS).toEqual(["id", "engine", "listed_as", "photos", "page", "in_stock", "price_eur", "vat_included", "vat_rate_percent", "note"]);
    expect(sheetRow(engine({ stock_status: "available", price_mode: "fixed", price_eur: "4920.50", vat_included: true, vat_rate: "0.2300" }), "https://shop.example")).toEqual([
      "em-0001",
      "BMW B58B30B",
      "complete engine",
      10,
      "https://shop.example/engines/b58b30b-bmw-em-0001",
      "yes",
      "4920,50",
      "yes",
      "23",
      "",
    ]);
    const sold = sheetRow(engine({ stock_status: "sold", listing_kind: "short_block" }), "https://shop.example");
    expect(sold.slice(5, 9)).toEqual(["", "", "", ""]);
    expect(sold[9]).toBe(
      "The photos show several parts: an order buys this listing as one item. Price the whole lot, or leave empty and sell by quote. Currently sold: not changed from this sheet.",
    );
    const csv = toCsv([COLUMNS, sheetRow(engine(), "https://shop.example")]);
    expect(csv.startsWith("﻿id;engine;listed_as;")).toBe(true);
    expect(csv.endsWith("\r\n")).toBe(true);
    // What is exported can be read back: the row the import needs is the row that was written.
    expect(parseSheet(csv)[0]).toMatchObject({ id: "em-0001", engine: "BMW B58B30B", price_eur: "", in_stock: "" });
  });

  it("a cell cannot smuggle a formula into a spreadsheet, and separators inside a cell are quoted", () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe('"\'=HYPERLINK(""http://x"")"');
    expect(csvCell("+cmd")).toBe("'+cmd");
    expect(csvCell("@sum")).toBe("'@sum");
    // A negative number is a number, not a formula: no apostrophe (its comma gets it quoted, as any comma does).
    expect(csvCell("-12")).toBe("-12");
    expect(csvCell("-12,5")).toBe('"-12,5"');
    expect(csvCell("a;b")).toBe('"a;b"');
    expect(csvCell("line\nbreak")).toBe('"line\nbreak"');
    expect(csvCell(10)).toBe("10");
    expect(csvCell("Mercedes-Benz")).toBe("Mercedes-Benz");
  });
});

describe("saved views", () => {
  it("keep only the filters their list understands, in one order", () => {
    expect(cleanQuery("inventory", "?stock=available&publication=published&page=3&bulk=publish&done=2&q= b58 ")).toBe("q=b58&publication=published&stock=available");
    expect(cleanQuery("inventory", "sort=price&dir=desc&evil=<script>")).toBe("sort=price&dir=desc");
    expect(cleanQuery("orders", "status=paid&assigned=me&view=saved&attention=1")).toBe("status=paid&attention=1&assigned=me");
    expect(cleanQuery("leads", "kind=quote&status=new&message=1")).toBe("status=new&kind=quote");
    expect(cleanQuery("leads", "")).toBe("");
    expect(cleanQuery("leads", `q=${"x".repeat(200)}`)).toBe(`q=${"x".repeat(80)}`);
  });
});

describe("reply templates", () => {
  it("fill in the name, the reference and the engine; an unknown or empty one is left as written", () => {
    const values = { name: "Jana Nováková", ref: "Q-1A2B3C4D", engine: "B58B30B" };
    expect(fillTemplate("Hello {name}, about {engine} ({ref}).", values)).toBe("Hello Jana Nováková, about B58B30B (Q-1A2B3C4D).");
    expect(fillTemplate("Price {price} for {engine}", values)).toBe("Price {price} for B58B30B");
    expect(fillTemplate("About {engine}", { ...values, engine: null })).toBe("About {engine}");
    expect(fillTemplate("About {engine}", { ...values, engine: "  " })).toBe("About {engine}");
  });
});

describe("a record's timeline", () => {
  it("tells an enquiry's story in order: arrival, notices, status, notes, replies, who it was given to", () => {
    const items = leadTimeline({
      createdAt: "2026-12-01T10:00:00.000Z",
      kind: "quote",
      notify: { customer: { mode: "console", delivered: false }, business: { mode: "smtp", delivered: true } },
      events: [{ actor: "ana@shop.example", from: "new", to: "contacted", createdAt: "2026-12-01T11:00:00.000Z" }],
      notes: [
        {
          author: "ana@shop.example",
          body: "Asked for the VIN.",
          kind: "reply",
          subject: "Your enquiry Q-1",
          delivery: { mode: "smtp", delivered: true },
          createdAt: "2026-12-01T11:00:00.000Z",
        },
        { author: "ben@shop.example", body: "Customer called back.", kind: "note", subject: null, delivery: null, createdAt: "2026-12-02T09:00:00.000Z" },
      ],
      holds: [{ ref: "H-1", status: "active", until: "2026-12-05T10:00:00.000Z", createdAt: "2026-12-01T10:00:00.000Z" }],
      audits: [
        { actor: "ana@shop.example", action: "lead.assign", data: { from: null, to: "Ben" }, at: "2026-12-01T12:00:00.000Z" },
        { actor: "ana@shop.example", action: "lead.something_else", data: {}, at: "2026-12-01T12:30:00.000Z" },
      ],
    });
    expect(items.map((i) => [i.at.slice(5, 16), i.kind, i.title, i.detail ?? "", i.actor ?? ""])).toEqual([
      ["12-01T10:00", "start", "Enquiry received (quote)", "", "the customer"],
      ["12-01T10:00", "mail", "Confirmation to the customer", "not sent: no mail provider is configured", ""],
      ["12-01T10:00", "mail", "Notice to the team", "sent", ""],
      ["12-01T10:00", "hold", "Listing held (H-1)", "active, until 2026-12-05", ""],
      ["12-01T11:00", "status", "Marked contacted", "was new", "ana@shop.example"],
      ["12-01T11:00", "reply", "Reply to the customer: Your enquiry Q-1", "sent", "ana@shop.example"],
      ["12-01T12:00", "assign", "Assigned to Ben", "", "ana@shop.example"],
      ["12-02T09:00", "note", "Internal note", "", "ben@shop.example"],
    ]);
    expect(items.find((i) => i.kind === "reply")!.body).toBe("Asked for the VIN.");
    expect(items.find((i) => i.title === "Confirmation to the customer")!.tone).toBe("warn");
  });

  it("tells an order's story in plain words, with the money alerts standing out", () => {
    const ev = (type: string, at: string, data: Record<string, unknown> = {}, actor = "system") => ({ actor, type, from_status: null, to_status: null, data, created_at: at });
    const items = orderTimeline(
      [
        ev("placed", "2026-12-01T10:00:00.000Z", {}, "customer"),
        ev("mail_placed", "2026-12-01T10:00:01.000Z", { customer: { mode: "smtp", delivered: true } }),
        ev("mail_placed", "2026-12-01T10:00:02.000Z", { business: { mode: "smtp", delivered: false, error: "no recipient configured (MAIL_TO)" } }),
        ev("confirmed", "2026-12-01T12:00:00.000Z", { note: "Fit confirmed for your VIN." }, "ana@shop.example"),
        ev("paid", "2026-12-02T09:00:00.000Z", { reference: "VS 2026-0001" }, "fin@shop.example"),
        ev("invoice_issued", "2026-12-02T09:00:01.000Z", { number: "2026-0001" }),
        ev("message", "2026-12-02T10:00:00.000Z", { subject: "Dispatch on Friday", body: "We ship on Friday." }, "ana@shop.example"),
        ev("mail_message", "2026-12-02T10:00:01.000Z", { customer: { mode: "console", delivered: false } }),
        ev("duplicate_payment", "2026-12-03T08:00:00.000Z", {}, "provider:stripe"),
        ev("mail_alert_duplicate_payment", "2026-12-03T08:00:01.000Z", { business: { mode: "smtp", delivered: false, error: "timeout" } }),
        ev("something_new", "2026-12-04T08:00:00.000Z"),
      ],
      [{ actor: "ana@shop.example", action: "order.assign", data: { from: "Ana", to: null }, at: "2026-12-01T11:00:00.000Z" }],
    );
    expect(items.map((i) => [i.title, i.detail ?? "", i.actor ?? "", i.tone])).toEqual([
      ["Order placed", "", "the customer", "plain"],
      ["Mail to the customer: order received", "sent", "", "ok"],
      ["Mail to the team: order received", "not sent: no team inbox is configured (MAIL_TO)", "", "warn"],
      ["Unassigned", "was Ana", "ana@shop.example", "plain"],
      ["Confirmed: fit and delivery price set", "", "ana@shop.example", "ok"],
      ["Paid", "reference VS 2026-0001", "fin@shop.example", "ok"],
      ["Invoice issued", "2026-0001", "", "ok"],
      ["Message to the customer: Dispatch on Friday", "", "ana@shop.example", "plain"],
      ["Mail to the customer: message from the team", "not sent: no mail provider is configured", "", "warn"],
      ["Paid a second time", "", "payment provider (stripe)", "alert"],
      ["Mail to the team: alert to the team (duplicate payment)", "failed: timeout", "", "alert"],
      ["Something new", "", "", "plain"],
    ]);
    expect(items.find((i) => i.title.startsWith("Confirmed"))!.body).toBe("Fit confirmed for your VIN.");
    expect(items.find((i) => i.title.startsWith("Message"))!.body).toBe("We ship on Friday.");
    expect(items.find((i) => i.title === "Paid a second time")!.body).toContain("Refund the extra payment");
  });

  it("says what happened to a mail, and who did a thing", () => {
    expect(mailWords(undefined)).toBe("waiting to be sent");
    expect(mailWords({ delivered: true })).toBe("sent");
    expect(mailWords({ mode: "resend", delivered: false })).toBe("failed");
    expect(actorWords("system")).toBeUndefined();
    expect(actorWords("customer")).toBe("the customer");
    expect(actorWords("provider:sandbox")).toBe("payment provider (sandbox)");
    expect(actorWords("sheet:prices.csv")).toBe("price sheet prices.csv");
    expect(actorWords("ana@shop.example")).toBe("ana@shop.example");
  });
});

describe("figures over time", () => {
  it("weeks start on Monday in UTC, and the last twelve end with this week", () => {
    expect(weekStart(new Date("2026-12-10T15:00:00Z"))).toBe("2026-12-07");
    expect(weekStart(new Date("2026-12-07T00:00:00Z"))).toBe("2026-12-07");
    expect(weekStart(new Date("2026-12-13T23:59:59Z"))).toBe("2026-12-07");
    expect(weekStart(new Date("2027-01-01T00:00:00Z"))).toBe("2026-12-28");
    const weeks = lastWeeks(new Date("2026-12-10T15:00:00Z"));
    expect(weeks).toHaveLength(12);
    expect([weeks[0], weeks[10], weeks[11]]).toEqual(["2026-09-21", "2026-11-30", "2026-12-07"]);
  });

  it("the median is the middle value, of two the mean, of none nothing", () => {
    expect(median([])).toBeNull();
    expect(median([5])).toBe(5);
    expect(median([9, 1, 5])).toBe(5);
    expect(median([1, 2, 3, 10])).toBe(2.5);
  });

  it("values fall into ordered groups, empty groups included, and a duration is said the way people say it", () => {
    const groups: [string, number][] = [
      ["up to 1", 1],
      ["up to 24", 24],
      ["longer", Infinity],
    ];
    expect(bucket([0.2, 1, 1.1, 24, 500], groups)).toEqual([
      { label: "up to 1", n: 2 },
      { label: "up to 24", n: 2 },
      { label: "longer", n: 1 },
    ]);
    expect(bucket([], groups).map((b) => b.n)).toEqual([0, 0, 0]);
    expect(durationWords(0.01)).toBe("1 minute");
    expect(durationWords(0.5)).toBe("30 minutes");
    expect(durationWords(1)).toBe("1 hour");
    expect(durationWords(30)).toBe("30 hours");
    expect(durationWords(72)).toBe("3 days");
  });

  it("an axis ends on a round number at or above the largest value", () => {
    expect([0, 1, 3, 5, 7, 12, 99, 100, 101, 4200].map(niceCeil)).toEqual([1, 1, 5, 5, 10, 20, 100, 100, 200, 5000]);
  });
});

describe("the audit log viewer", () => {
  it("links an entry to its record where there is a page for it, and shows its details as text", () => {
    expect(auditLink({ entity: "order", entityId: "0d6b3c1e-0000-4000-8000-000000000001" })).toBe("/admin/orders/0d6b3c1e-0000-4000-8000-000000000001");
    expect(auditLink({ entity: "lead", entityId: "0d6b3c1e-0000-4000-8000-000000000001" })).toBe("/admin/leads/0d6b3c1e-0000-4000-8000-000000000001");
    expect(auditLink({ entity: "engine", entityId: "em-0001" })).toBe("/admin/inventory/em-0001");
    expect(auditLink({ entity: "engine", entityId: "../../etc" })).toBeNull();
    expect(auditLink({ entity: "customer", entityId: null })).toBeNull();
    expect(auditLink({ entity: "order", entityId: "javascript:alert(1)" })).toBeNull();
    expect(auditDetails({ number: "2026-0001", bulk: true, before: { price: null }, empty: "", none: null })).toEqual([
      "number: 2026-0001",
      "bulk: true",
      'before: {"price":null}',
    ]);
    expect(auditDetails({ long: "x".repeat(500) })[0]).toHaveLength(300);
  });

  it("can be read by the owner, an administrator and finance, and by no one else", () => {
    expect(ROLES.filter((r) => can(r, "audit.read"))).toEqual(["owner", "admin", "finance"]);
  });
});
