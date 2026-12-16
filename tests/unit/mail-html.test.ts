import { describe, expect, it } from "vitest";
import { localePath, locales, type Locale } from "@/i18n/config";
import { displayUrl, escapeHtml, htmlWords, mailHtml } from "@/lib/mail-html";
import { moneyAlertMail, orderMails, type OrderMail } from "@/lib/orders/mails";
import type { FullOrder } from "@/lib/orders/service";

const order = (locale: string, over: Partial<FullOrder> = {}): FullOrder =>
  ({
    id: "0d6b3c1e-0000-4000-8000-000000000001",
    ref: "EM-1A2B3C4D",
    locale,
    status: "awaiting_payment",
    name: "Jana Nováková",
    email: "jana@example.com",
    phone: "+421900123456",
    company: null,
    vat_id: null,
    ship_country: "SK",
    payment_method: "bank_transfer",
    items: [
      { engine_id: "em-0001", sku: "EM-0001-B58B30B", manufacturer: "BMW", code: "B58B30B", title: "BMW B58B30B", unit_gross_cents: 492000, unit_vat_cents: 92000, vat_rate: 0.23 },
    ],
    shipping_gross_cents: 10000,
    total_gross_cents: 502000,
    refunded_total_cents: 0,
    expires_at: "2026-12-12T10:00:00.000Z",
    carrier: "DPD",
    tracking_number: "0123456789",
    tracking_url: "https://tracking.example/p?n=0123456789&lang=sk",
    ...over,
  }) as unknown as FullOrder;
const ctx = (locale: string) => ({
  link: `https://shop.example${localePath(locale as Locale, "/orders/EM-1A2B3C4D")}?t=se-cr_et`,
  bank: { holder: "EngineMarket s.r.o.", iban: "SK3112000000198742637541", bic: "TATRSKBX", bankName: "Tatra banka" },
  settings: { contact: { email: "sales@shop.example" } } as never,
  note: "Fits the G20 with the listed loom.",
  refundCents: 502000,
});
const html = (m: { subject: string; text: string }, lang = "en") => mailHtml({ subject: m.subject, text: m.text, brand: "EngineMarket", lang });
const URLS = /https?:\/\/[^\s<>"']+/g;
const flat = (s: string) => s.replace(/[  ]/g, " ").replace(/\s+/g, " ");

const KINDS: OrderMail[] = ["placed", "confirmed", "paid", "shipped", "delivered", "cancelled", "expired", "refunded"];
const STATUS: Record<OrderMail, string> = {
  placed: "awaiting_payment",
  confirmed: "awaiting_payment",
  paid: "paid",
  shipped: "shipped",
  delivered: "delivered",
  cancelled: "cancelled",
  expired: "expired",
  refunded: "refunded",
};

describe("the HTML part of a mail", () => {
  it("says everything the text says, for every order mail in every language, to the customer and to the team", () => {
    let checked = 0;
    for (const locale of locales) {
      for (const kind of KINDS) {
        for (const method of ["bank_transfer", "card"] as const) {
          for (const m of orderMails(kind, order(locale, { status: STATUS[kind], payment_method: method } as never), ctx(locale))) {
            const out = html(m, locale);
            // A fact is written "Name: value" in the text and as two cells in the HTML: colons are left out of the comparison.
            const words = flat(htmlWords(out)).replaceAll(":", "");
            // Every line of the text, without its addresses (those are compared as links below), is in the HTML.
            for (const line of m.text.split("\n")) {
              for (const piece of line.split(URLS)) {
                const want = flat(piece).replaceAll(":", "").trim();
                if (want) expect(words, `${locale} ${kind} ${m.audience}: "${want}"`).toContain(want);
              }
            }
            // Every address in the text is a link to exactly that address, private key included.
            for (const url of m.text.match(URLS) ?? []) expect(out, `${locale} ${kind}: ${url}`).toContain(`href="${escapeHtml(url.replace(/[.,;:!?)]+$/, ""))}"`);
            checked++;
          }
        }
      }
    }
    expect(checked).toBe(locales.length * KINDS.length * 2 * 2);
  });

  it("lays the order out: amounts in a table with the total last, bank details as facts, the order page as a button", () => {
    const [m] = orderMails("placed", order("en"), ctx("en"));
    const out = html(m);
    // Three amounts: the engine, the delivery, the total; the total is the heavy row.
    const amounts = out.match(/<tr><td style="[^"]*">(?:BMW B58B30B \(EM-0001-B58B30B\)|Delivery to SK|Total incl\. VAT)<\/td>/g) ?? [];
    expect(amounts).toHaveLength(3);
    expect(out).toMatch(/font-weight:700;">Total incl\. VAT<\/td>/);
    expect(out).toMatch(/color:#4f585e;font-weight:400;">Delivery to SK<\/td>/);
    // Bank details: one row each, the IBAN as written in the text.
    expect(out).toMatch(/>IBAN<\/td><td [^>]*>SK31 1200 0000 1987 4263 7541<\/td>/);
    expect(out).toMatch(/>Reference<\/td><td [^>]*>EM-1A2B3C4D<\/td>/);
    // "Your order page: <address>" is one button with those words; the private key is in the link, not on screen.
    expect(out).toContain('href="https://shop.example/orders/EM-1A2B3C4D?t=se-cr_et"');
    expect(out).toMatch(/text-decoration:none;">Your order page<\/a>/);
    expect(htmlWords(out)).not.toContain("se-cr_et");
    // The heading is the subject without the shop's name; the band carries the name; the signature is below.
    expect(out).toContain(">Your order EM-1A2B3C4D</h1>");
    // The band writes the approved wordmark's colours: red E and M around plain letters.
    expect(out).toMatch(/<span style="color:#[0-9a-fA-F]{6};">E<\/span>ngine<span style="color:#[0-9a-fA-F]{6};">M<\/span>arket<\/td>/);
    expect(out).not.toContain("///");
    expect(out).toMatch(/EngineMarket · <a href="https?:\/\/[^"]+"[^>]*>[^<]+<\/a><\/td>/);
    expect(out).toContain('<html lang="en">');
  });

  it("a long sentence before an address stays a sentence, and the button shows where it leads", () => {
    const [m] = orderMails("placed", order("en", { payment_method: "card" } as never), ctx("en"));
    const out = html(m);
    expect(out).toContain('<p style="margin:0 0 16px;">Pay securely by card from your order page:</p>');
    expect(out).toMatch(/text-decoration:none;">shop\.example\/orders\/EM-1A2B3C4D<\/a>/);
  });

  it("has one main action: the first button is solid, a later one outlined", () => {
    const [m] = orderMails("shipped", order("en", { status: "shipped" } as never), ctx("en"));
    const out = html(m);
    const boxes = [...out.matchAll(/<td style="(background:[^"]*)border-radius:6px;"><a href="([^"]+)"[^>]*(color:#[0-9a-f]{6});text-decoration:none;">([^<]+)<\/a>/g)].map((b) => [
      b[4],
      b[1],
      b[3],
    ]);
    expect(boxes).toEqual([
      ["Tracking", "background:#d71935;border:1px solid #d71935;", "color:#ffffff"],
      ["Your order page", "background:#ffffff;border:1px solid #121518;", "color:#121518"],
    ]);
    expect(out).not.toContain("@@");
  });

  it("marks the language of a customer's mail", () => {
    const [m] = orderMails("paid", order("sk", { status: "paid" } as never), ctx("sk"));
    expect(html(m, "sk")).toContain('<html lang="sk">');
  });

  it("team alerts are laid out by the same rules", () => {
    const m = moneyAlertMail({ id: "0d6b3c1e-0000-4000-8000-000000000001", ref: "EM-1A2B3C4D", name: "Jana Nováková", status: "cancelled" } as never, "refund_due", {
      Amount: "5 020,00 €",
    });
    const out = html(m);
    expect(out).toMatch(/>Order<\/td><td [^>]*>EM-1A2B3C4D<\/td>/);
    expect(out).toMatch(/>Amount<\/td><td [^>]*>5 020,00 €<\/td>/);
    expect(out).toMatch(/text-decoration:none;">Admin<\/a>/);
  });

  it("is safe with what people type: markup is shown as text and only web addresses become links", () => {
    const out = html({
      subject: "EngineMarket: <b>hello</b>",
      text: [
        'Hello <script>alert("x")</script> & co,',
        "",
        'Note: "quoted" <img src=x onerror=alert(1)>',
        "",
        "javascript:alert(1)",
        "",
        "See https://ok.example/a?b=1&c=<d> now.",
      ].join("\n"),
    });
    expect(out).not.toMatch(/<script|<img|<b>hello/);
    expect(out).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; co,");
    expect(out).not.toContain('href="javascript:');
    expect(out).toContain('href="https://ok.example/a?b=1&amp;c="');
    expect(out).toContain("&lt;b&gt;hello&lt;/b&gt;</h1>");
  });

  it("uses nothing from outside the mail: no images, scripts, style sheets or forms", () => {
    for (const kind of KINDS) {
      const out = html(orderMails(kind, order("de", { status: STATUS[kind] } as never), ctx("de"))[0], "de");
      expect(out).not.toMatch(/<img|<script|<link|<form|<iframe|url\(|@import|<style/i);
      expect(out.startsWith("<!doctype html>")).toBe(true);
    }
  });

  it("a text it has no rule for is still a whole mail: paragraphs, nothing dropped", () => {
    const text = "One line.\nSecond line of the same paragraph.\n\n\n   \nA sentence that holds a colon: like this one, stays a sentence.\n\nEnd";
    const out = html({ subject: "probe", text });
    expect(htmlWords(out)).toContain("One line. Second line of the same paragraph. A sentence that holds a colon: like this one, stays a sentence. End");
    expect(out).toContain("One line.<br>Second line of the same paragraph.");
    expect(out).not.toContain('<td style="padding:10px 12px 10px 0');
    expect(out).toContain(">Probe</h1>");
  });

  it("shows an address without its scheme and query", () => {
    expect(displayUrl("https://shop.example/sk/orders/EM-1?t=abc#review")).toBe("shop.example/sk/orders/EM-1#review");
    expect(displayUrl("https://shop.example/")).toBe("shop.example");
    expect(displayUrl("not an address")).toBe("not an address");
  });
});
