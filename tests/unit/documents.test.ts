import fs from "node:fs";
import path from "node:path";
import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { documentTexts } from "@/content/documents";
import { locales } from "@/i18n/config";
import { buildDocument, impliedRate, sellerOf, type OrderForDocument } from "@/lib/documents/model";
import { formatIbanGroups, renderDocument } from "@/lib/documents/render";
import { PdfDoc } from "@/lib/pdf/doc";
import { FontError, parseFont } from "@/lib/pdf/font";

const font = parseFont(fs.readFileSync(path.join(process.cwd(), "assets", "fonts", "Geist-Regular.ttf")));

// Reads a PDF the way a reader does, far enough for these tests: the object table, and the text of each page
// (glyph numbers turned back into characters through the font).
const glyphToChar = new Map<number, string>();
for (let cp = 0x20; cp < 0x2200; cp++) {
  const g = font.glyphOf(cp);
  if (g && !glyphToChar.has(g)) glyphToChar.set(g, String.fromCodePoint(cp));
}
function readPdf(pdf: Buffer) {
  const raw = pdf.toString("latin1");
  const startxref = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(raw)![1]);
  const xref = raw.slice(startxref);
  const size = Number(/^xref\n0 (\d+)\n/.exec(xref)![1]);
  const offsets = [...xref.matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  const streams: Buffer[] = [];
  for (const m of raw.matchAll(/\/Length (\d+) >>\nstream\n/g)) {
    const start = m.index + m[0].length;
    streams.push(inflateSync(pdf.subarray(start, start + Number(m[1]))));
  }
  const pages = streams
    .map((s) => s.toString("latin1"))
    .filter((s) => s.includes(" Tj"))
    .map((s) => [...s.matchAll(/<([0-9A-F]+)> Tj/g)].map((m) => (m[1].match(/.{4}/g) ?? []).map((h) => glyphToChar.get(parseInt(h, 16)) ?? "�").join("")));
  return { raw, size, offsets, streams, pages, text: pages.map((p) => p.join("\n")).join("\n\f\n") };
}

const company = {
  legalName: "EngineMarket s.r.o.",
  street: "Priemyselná 12",
  postcode: "010 01",
  town: "Žilina",
  country: "Slovakia",
  registerNumber: "55 123 456",
  vatId: "SK2120000000",
};
const contact = { email: "sales@enginemarket.eu", phone: "+421 900 000 000" };
const site = { name: "EngineMarket", url: "https://enginemarket.eu" };
const seller = sellerOf(company, contact, site)!;

const order = (over: Partial<OrderForDocument> = {}): OrderForDocument => ({
  ref: "EM-1A2B3C4D",
  locale: "sk",
  status: "paid",
  customer_type: "private",
  name: "Jana Nováková",
  company: null,
  vat_id: null,
  ship_name: "Jana Nováková",
  ship_street: "Hlavná 12",
  ship_postcode: "022 01",
  ship_town: "Čadca",
  ship_country: "SK",
  vin: "WBA5R1C50KA123456",
  vehicle: "BMW 340i (G20)",
  payment_method: "bank_transfer",
  shipping_gross_cents: 12000,
  shipping_vat_cents: 2244,
  total_gross_cents: 504000,
  bank_snapshot: { holder: "EngineMarket s.r.o.", iban: "SK3112000000198742637541", bic: "TATRSKBX", bankName: "Tatra banka" },
  created_at: "2026-12-07T09:30:00.000Z",
  paid_at: "2026-12-08T14:00:00.000Z",
  items: [{ title: "BMW B58B30B", sku: "EM-0001-B58B30B", unit_gross_cents: 492000, unit_vat_cents: 92000, vat_rate: 0.23 }],
  ...over,
});
const build = (o: OrderForDocument, kind: "confirmation" | "invoice", number: string | null = null) =>
  buildDocument(o, { kind, seller, number, issuedAt: "2026-12-08T14:00:05.000Z", deliveryLabel: documentTexts[o.locale as "sk"].delivery, currency: "EUR" });
const nb = (s: string) => s.replace(/[  ]/g, " ");

describe("the business's details gate every document", () => {
  it("no seller until the legal name, the whole address and the VAT ID are entered", () => {
    expect(seller).toMatchObject({
      name: "EngineMarket s.r.o.",
      lines: ["Priemyselná 12", "010 01 Žilina", "Slovakia"],
      vatId: "SK2120000000",
      regNo: "55 123 456",
      web: "enginemarket.eu",
    });
    for (const missing of ["legalName", "street", "postcode", "town", "country", "vatId"] as const) {
      expect(sellerOf({ ...company, [missing]: "  " }, contact, site), missing).toBeNull();
    }
    // The register number and the contact details are shown when set, but nothing waits for them.
    expect(sellerOf({ ...company, registerNumber: "" }, { email: "", phone: "" }, site)).toMatchObject({ regNo: undefined, email: undefined, phone: undefined });
  });
});

describe("what a document says", () => {
  it("each line carries net, VAT and gross; delivery gets the rate its amounts imply; totals are grouped by rate", () => {
    const d = build(order(), "invoice", "2026-0001");
    expect(d.lines).toEqual([
      { kind: "item", title: "BMW B58B30B", sku: "EM-0001-B58B30B", qty: 1, unitNetCents: 400000, vatRate: 0.23, vatCents: 92000, grossCents: 492000 },
      { kind: "delivery", title: "Doprava: Slovensko", qty: 1, unitNetCents: 9756, vatRate: 0.23, vatCents: 2244, grossCents: 12000 },
    ]);
    expect(d.totals).toEqual({ groups: [{ vatRate: 0.23, netCents: 409756, vatCents: 94244 }], netCents: 409756, vatCents: 94244, grossCents: 504000 });
    expect(d).toMatchObject({ number: "2026-0001", orderRef: "EM-1A2B3C4D", paidAt: "2026-12-08T14:00:00.000Z", bank: null, deliverTo: null, locale: "sk" });
    expect(impliedRate(12000, 2244)).toBe(0.23);
    expect(impliedRate(10000, 0)).toBe(0);
  });

  it("two VAT rates give two groups, highest first, and the groups add up to the total", () => {
    const o = order({
      items: [
        { title: "A", sku: "A-1", unit_gross_cents: 123000, unit_vat_cents: 23000, vat_rate: 0.23 },
        { title: "B", sku: "B-1", unit_gross_cents: 110000, unit_vat_cents: 10000, vat_rate: 0.1 },
      ],
      shipping_gross_cents: 12300,
      shipping_vat_cents: 2300,
      total_gross_cents: 245300,
    });
    const t = build(o, "invoice", "2026-0002").totals!;
    expect(t.groups).toEqual([
      { vatRate: 0.23, netCents: 110000, vatCents: 25300 },
      { vatRate: 0.1, netCents: 100000, vatCents: 10000 },
    ]);
    expect(t.netCents + t.vatCents).toBe(t.grossCents);
    expect(t.grossCents).toBe(245300);
  });

  it("refuses to produce a document whose lines do not add up to what the order charges", () => {
    expect(() => build(order({ total_gross_cents: 504001 }), "invoice", "2026-0003")).toThrow(/differs from order total/);
  });

  it("has no total while the delivery price is not confirmed", () => {
    const d = build(order({ status: "pending_confirmation", shipping_gross_cents: null, shipping_vat_cents: null, total_gross_cents: null, paid_at: null }), "confirmation");
    expect(d.totals).toBeNull();
    expect(d.lines).toHaveLength(1);
    expect(d.bank).toBeNull();
  });

  it("names the company as buyer with the person as contact, and a different receiver separately", () => {
    const d = build(order({ customer_type: "business", company: "Autoservis Kováč s.r.o.", vat_id: "SK2020123456", ship_name: "Sklad Kováč" }), "invoice", "2026-0004");
    expect(d.buyer).toEqual({ name: "Autoservis Kováč s.r.o.", lines: ["Jana Nováková", "Hlavná 12", "022 01 Čadca", "Slovensko"], vatId: "SK2020123456" });
    expect(d.deliverTo).toBe("Sklad Kováč");
  });

  it("carries the bank details only on the confirmation of an unpaid bank-transfer order", () => {
    const unpaid = order({ status: "awaiting_payment", paid_at: null });
    expect(build(unpaid, "confirmation").bank).toMatchObject({ iban: "SK3112000000198742637541" });
    expect(build(order(), "confirmation").bank).toBeNull();
    expect(build({ ...unpaid, payment_method: "card" }, "confirmation").bank).toBeNull();
    expect(formatIbanGroups("SK3112000000198742637541")).toBe("SK31 1200 0000 1987 4263 7541");
  });
});

describe("the PDF", () => {
  it("is a well-formed file: every object where the table says it is", () => {
    const pdf = renderDocument(build(order(), "invoice", "2026-0001"), font);
    const { raw, size, offsets } = readPdf(pdf);
    expect(raw.startsWith("%PDF-1.7\n")).toBe(true);
    expect(raw.endsWith("%%EOF\n")).toBe(true);
    expect(offsets).toHaveLength(size - 1);
    offsets.forEach((off, i) => expect(raw.slice(off, off + `${i + 1} 0 obj\n`.length), `object ${i + 1}`).toBe(`${i + 1} 0 obj\n`));
    expect(raw).toContain("/Type /Catalog /Pages 2 0 R /Lang (sk)");
    expect(raw).toContain("/Subtype /CIDFontType2");
    expect(raw).toContain(`/Length1 ${font.data.length}`);
    expect(raw).toMatch(/\/Count 1 >>/);
    // The same data gives the same file, byte for byte: an issued invoice can be produced again unchanged.
    expect(renderDocument(build(order(), "invoice", "2026-0001"), font).equals(pdf)).toBe(true);
  });

  it("embeds the font unchanged and maps every glyph it used back to its character", () => {
    const pdf = renderDocument(build(order(), "invoice", "2026-0001"), font);
    const { streams } = readPdf(pdf);
    expect(streams.some((s) => s.equals(font.data))).toBe(true);
    const cmap = streams.map((s) => s.toString("latin1")).find((s) => s.includes("begincmap"))!;
    const g = (ch: string) => font.glyphOf(ch.codePointAt(0)!).toString(16).toUpperCase().padStart(4, "0");
    for (const ch of "ČŽá€") expect(cmap, ch).toContain(`<${g(ch)}> <${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}>`);
  });

  it("an invoice states seller, buyer, number, dates, each line with net, rate, VAT and gross, and the totals", () => {
    const text = nb(readPdf(renderDocument(build(order(), "invoice", "2026-0001"), font)).text);
    for (const want of [
      "/// EngineMarket".slice(4),
      "Faktúra",
      "2026-0001",
      "DODÁVATEĽ",
      "EngineMarket s.r.o.",
      "Priemyselná 12",
      "010 01 Žilina",
      "IČO: 55 123 456",
      "IČ DPH: SK2120000000",
      "ODBERATEĽ",
      "Jana Nováková",
      "022 01 Čadca",
      "Slovensko",
      "ČÍSLO FAKTÚRY",
      "ČÍSLO OBJEDNÁVKY",
      "EM-1A2B3C4D",
      "7. decembra 2026",
      "DÁTUM VYHOTOVENIA",
      "DÁTUM PRIJATIA PLATBY",
      "8. decembra 2026",
      "Bankový prevod",
      "BMW 340i (G20)",
      "WBA5R1C50KA123456",
      "BMW B58B30B",
      "EM-0001-B58B30B",
      "4 000,00 €",
      "23 %",
      "920,00 €",
      "4 920,00 €",
      "Doprava: Slovensko",
      "97,56 €",
      "22,44 €",
      "120,00 €",
      "Základ dane 23 %",
      "4 097,56 €",
      "DPH 23 %",
      "942,44 €",
      "Spolu s DPH",
      "5 040,00 €",
      "Uhradené v plnej výške dňa 8. decembra 2026. Neplaťte.",
      "Strana 1 z 1",
      "sales@enginemarket.eu · +421 900 000 000 · enginemarket.eu",
    ])
      expect(text, want).toContain(want);
    // An invoice does not carry the confirmation's words or bank details.
    expect(text).not.toContain("nie je daňovým dokladom");
    expect(text).not.toContain("SK31 1200");
  });

  it("a confirmation of an unpaid bank-transfer order says how to pay and that it is not a tax document", () => {
    const text = nb(readPdf(renderDocument(build(order({ status: "awaiting_payment", paid_at: null, locale: "en" }), "confirmation"), font)).text);
    for (const want of [
      "Order confirmation",
      "EM-1A2B3C4D",
      "Please pay by bank transfer, quoting the reference exactly:",
      "SK31 1200 0000 1987 4263 7541",
      "TATRSKBX",
      "Tatra banka",
      "€5,040.00",
      "This confirmation is not a tax document. An invoice is issued once the order is paid.",
      "Page 1 of 1",
    ])
      expect(text, want).toContain(want);
    expect(text).not.toContain("Invoice number");
    expect(text).not.toContain("Paid in full");
  });

  it("a confirmation whose delivery price is open shows no total it does not know", () => {
    const o = order({ status: "pending_confirmation", shipping_gross_cents: null, shipping_vat_cents: null, total_gross_cents: null, paid_at: null, locale: "de" });
    const text = nb(readPdf(renderDocument(build(o, "confirmation"), font)).text);
    expect(text).toContain("Auftragsbestätigung");
    expect(text).toContain("wird bestätigt");
    expect(text).toContain("Der Gesamtbetrag steht fest, sobald der Lieferpreis bestätigt ist.");
    expect(text).not.toContain("Lieferung:");
    expect(text).not.toContain("Banküberweisung und geben");
  });

  it("is written in the language of the order, in all four", () => {
    for (const locale of locales) {
      const t = documentTexts[locale];
      const text = readPdf(renderDocument(build(order({ locale }), "invoice", "2026-0009"), font)).text;
      for (const want of [t.invoice, t.seller.toUpperCase(), t.buyer.toUpperCase(), t.invoiceNo.toUpperCase(), t.total, t.page(1, 1)])
        expect(text, `${locale}: ${want}`).toContain(want);
      // Nothing the font cannot draw: no replacement boxes, no question marks standing in for letters.
      expect(text).not.toContain("�");
      expect(text).not.toMatch(/\w\?\w/);
    }
  });

  it("runs on to further pages with the column heads repeated and every page numbered", () => {
    const items = Array.from({ length: 40 }, (_, i) => ({ title: `Engine ${i + 1}`, sku: `SKU-${i + 1}`, unit_gross_cents: 123000, unit_vat_cents: 23000, vat_rate: 0.23 }));
    const o = order({ locale: "en", items, shipping_gross_cents: 12300, shipping_vat_cents: 2300, total_gross_cents: 40 * 123000 + 12300 });
    const { pages, raw } = readPdf(renderDocument(build(o, "invoice", "2026-0010"), font));
    expect(pages.length).toBeGreaterThan(1);
    expect(raw).toContain(`/Count ${pages.length} >>`);
    pages.forEach((page, i) => {
      expect(page).toContain("ITEM");
      expect(page).toContain(`Page ${i + 1} of ${pages.length}`);
      expect(page).toContain("EngineMarket s.r.o. · Priemyselná 12 · 010 01 Žilina · Slovakia · Company reg. no. 55 123 456 · VAT ID SK2120000000");
    });
    const all = pages.flat();
    for (let i = 1; i <= 40; i++) expect(all, `Engine ${i}`).toContain(`Engine ${i}`);
    expect(all).toContain("€49,323.00");
  });
});

describe("the PDF writer and font reader", () => {
  it("draws a character the font lacks as a question mark, never nothing", () => {
    const doc = new PdfDoc(font, { title: "t", author: "a", created: new Date(0) });
    doc.text("ok 你 ok", 10, 10);
    expect(readPdf(doc.bytes()).text).toBe("ok ? ok");
  });

  it("measures and wraps text", () => {
    const doc = new PdfDoc(font, { title: "t", author: "a", created: new Date(0) });
    expect(doc.widthOf("", 10)).toBe(0);
    expect(doc.widthOf("AA", 10)).toBeCloseTo(doc.widthOf("A", 10) * 2, 6);
    expect(doc.widthOf("A", 20)).toBeCloseTo(doc.widthOf("A", 10) * 2, 6);
    const lines = doc.wrap("one two three four five six seven eight nine ten", 10, 80);
    expect(lines.length).toBeGreaterThan(2);
    expect(lines.join(" ")).toBe("one two three four five six seven eight nine ten");
    for (const l of lines) expect(doc.widthOf(l, 10)).toBeLessThanOrEqual(80);
    // A word wider than the column is broken rather than left to run off the page.
    const broken = doc.wrap("averyveryveryveryverylongword", 10, 40);
    expect(broken.join("")).toBe("averyveryveryveryverylongword");
    for (const l of broken) expect(doc.widthOf(l, 10)).toBeLessThanOrEqual(40);
  });

  it("refuses a file that is not a TrueType font", () => {
    expect(() => parseFont(Buffer.from("not a font at all, just some text"))).toThrow(FontError);
    expect(() => parseFont(Buffer.alloc(4))).toThrow(FontError);
  });
});

// Set DUMP_DOCUMENTS to a folder to write sample documents there, for looking at.
if (process.env.DUMP_DOCUMENTS) {
  it("writes samples", () => {
    const out = process.env.DUMP_DOCUMENTS!;
    fs.writeFileSync(path.join(out, "invoice-sk.pdf"), renderDocument(build(order(), "invoice", "2026-0001"), font));
    fs.writeFileSync(
      path.join(out, "confirmation-en.pdf"),
      renderDocument(
        build(
          order({
            status: "awaiting_payment",
            paid_at: null,
            locale: "en",
            customer_type: "business",
            company: "Autoservis Kováč s.r.o.",
            vat_id: "SK2020123456",
            ship_name: "Sklad Kováč",
          }),
          "confirmation",
        ),
        font,
      ),
    );
  });
}
