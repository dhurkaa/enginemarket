import { documentTexts } from "@/content/documents";
import { intlLocales } from "@/i18n/config";
import { PdfDoc, type Rgb } from "@/lib/pdf/doc";
import type { PdfFont } from "@/lib/pdf/font";
import type { OrderDocument } from "./model";

// Lays an order document out on A4 and returns the PDF. Pure: the same data and font give the same bytes.

const INK: Rgb = [0.07, 0.082, 0.094];
const MUTED: Rgb = [0.31, 0.345, 0.369];
const LINE: Rgb = [0.765, 0.792, 0.804];
const WASH: Rgb = [0.953, 0.961, 0.965];
const RED: Rgb = [0.843, 0.098, 0.208];

const LEFT = 56;
const RIGHT = 539.28;
const WIDTH = RIGHT - LEFT;
const BOTTOM = 770;

export function formatIbanGroups(iban: string): string {
  return iban
    .replace(/\s+/g, "")
    .replace(/(.{4})/g, "$1 ")
    .trim();
}

export function renderDocument(d: OrderDocument, font: PdfFont): Buffer {
  const t = documentTexts[d.locale];
  const intl = intlLocales[d.locale];
  const money = (cents: number) => new Intl.NumberFormat(intl, { style: "currency", currency: d.currency }).format(cents / 100);
  const date = (iso: string) => new Intl.DateTimeFormat(intl, { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Bratislava" }).format(new Date(iso));
  const percent = (rate: number) => new Intl.NumberFormat(intl, { style: "percent", maximumFractionDigits: 1 }).format(rate);

  const title = d.kind === "invoice" ? t.invoice : t.confirmation;
  const heading = d.kind === "invoice" && d.number ? `${title} ${d.number}` : `${title} ${d.orderRef}`;
  const doc = new PdfDoc(font, { title: heading, author: d.seller.name, subject: d.orderRef, lang: d.locale, created: new Date(d.issuedAt) });

  // --- Head: the brand on the left, what this document is on the right ----------------------------------
  // The approved wordmark colours its E and M red; the PDF writer sets type, not artwork, so the name is
  // typeset in those runs. Any other brand name is printed plainly.
  const runs: [string, Rgb][] =
    d.seller.brand === "EngineMarket"
      ? [
          ["E", RED],
          ["ngine", INK],
          ["M", RED],
          ["arket", INK],
        ]
      : [[d.seller.brand, INK]];
  let brandX = LEFT;
  for (const [piece, color] of runs) brandX += doc.text(piece, brandX, 70, { size: 15, bold: true, color });
  doc.text(title, RIGHT, 66, { size: 18, bold: true, color: INK, align: "right" });
  doc.text(d.kind === "invoice" && d.number ? d.number : d.orderRef, RIGHT, 82, { size: 10.5, color: MUTED, align: "right" });
  doc.line(LEFT, 96, RIGHT, 96, { width: 1.2, color: INK });

  // --- Seller and buyer ----------------------------------------------------------------------------------
  const label = (text: string, x: number, y: number) => doc.text(text.toUpperCase(), x, y, { size: 7, color: MUTED });
  const party = (heading: string, p: { name: string; lines: string[]; regNo?: string; vatId?: string }, x: number, width: number, extra: string[] = []) => {
    let y = 120;
    label(heading, x, y);
    y += 15;
    for (const l of doc.wrap(p.name, 10.5, width)) {
      doc.text(l, x, y, { size: 10.5, bold: true, color: INK });
      y += 14;
    }
    const rest = [...p.lines, ...(p.regNo ? [`${t.regNo}: ${p.regNo}`] : []), ...(p.vatId ? [`${t.vatId}: ${p.vatId}`] : []), ...extra];
    for (const raw of rest) {
      for (const l of doc.wrap(raw, 9.5, width)) {
        doc.text(l, x, y, { size: 9.5, color: INK });
        y += 13;
      }
    }
    return y;
  };
  const colW = WIDTH / 2 - 16;
  const sellerEnd = party(t.seller, d.seller, LEFT, colW);
  const buyerEnd = party(t.buyer, d.buyer, LEFT + WIDTH / 2 + 16, colW, d.deliverTo ? [`${t.deliverTo}: ${d.deliverTo}`] : []);
  let y = Math.max(sellerEnd, buyerEnd) + 14;

  // --- The facts of the document, four to a row ------------------------------------------------------------
  const facts: [string, string][] = [];
  if (d.kind === "invoice" && d.number) facts.push([t.invoiceNo, d.number]);
  facts.push([t.orderNo, d.orderRef], [t.orderDate, date(d.orderedAt)]);
  if (d.kind === "invoice") {
    facts.push([t.issueDate, date(d.issuedAt)]);
    if (d.paidAt) facts.push([t.paymentDate, date(d.paidAt)]);
  }
  facts.push([t.paymentMethod, t.methods[d.paymentMethod]]);
  if (d.vehicle) facts.push([t.vehicle, d.vehicle]);
  if (d.vin) facts.push([t.vin, d.vin]);
  doc.line(LEFT, y, RIGHT, y, { color: LINE });
  y += 18;
  const cell = WIDTH / 4;
  for (let i = 0; i < facts.length; i += 4) {
    const row = facts.slice(i, i + 4);
    let rowEnd = y;
    row.forEach(([k, v], j) => {
      const x = LEFT + j * cell;
      label(k, x, y);
      let vy = y + 14;
      for (const l of doc.wrap(v, 9.5, cell - 10)) {
        doc.text(l, x, vy, { size: 9.5, color: INK });
        vy += 13;
      }
      rowEnd = Math.max(rowEnd, vy);
    });
    y = rowEnd + 8;
  }
  y += 4;

  // --- Lines -----------------------------------------------------------------------------------------------
  // Columns, right edges: quantity, unit price, VAT rate, VAT, total. The description takes what is left.
  const col = { qty: LEFT + 200, unit: LEFT + 290, rate: LEFT + 340, vat: LEFT + 398, gross: RIGHT };
  const descW = col.qty - 34 - LEFT - 8;
  const tableHead = () => {
    doc.rect(LEFT, y, WIDTH, 22, WASH);
    const hy = y + 14;
    doc.text(t.item.toUpperCase(), LEFT + 8, hy, { size: 7, color: MUTED });
    doc.text(t.qty.toUpperCase(), col.qty, hy, { size: 7, color: MUTED, align: "right" });
    doc.text(t.unitNet.toUpperCase(), col.unit, hy, { size: 7, color: MUTED, align: "right" });
    doc.text(t.vatRate.toUpperCase(), col.rate, hy, { size: 7, color: MUTED, align: "right" });
    doc.text(t.vat.toUpperCase(), col.vat, hy, { size: 7, color: MUTED, align: "right" });
    doc.text(t.gross.toUpperCase(), col.gross - 8, hy, { size: 7, color: MUTED, align: "right" });
    y += 22;
  };
  const room = (need: number) => {
    if (y + need <= BOTTOM) return;
    doc.addPage();
    y = 64;
    tableHead();
  };
  tableHead();
  for (const l of d.lines) {
    const titleLines = doc.wrap(l.title, 9.5, descW);
    const h = 12 + titleLines.length * 13 + (l.sku ? 11 : 0) + 4;
    room(h);
    let ty = y + 16;
    for (const tl of titleLines) {
      doc.text(tl, LEFT + 8, ty, { size: 9.5, color: INK });
      ty += 13;
    }
    if (l.sku) doc.text(l.sku, LEFT + 8, ty - 2, { size: 7.5, color: MUTED });
    const ny = y + 16;
    doc.text(String(l.qty), col.qty, ny, { size: 9.5, color: INK, align: "right" });
    doc.text(money(l.unitNetCents), col.unit, ny, { size: 9.5, color: INK, align: "right" });
    doc.text(percent(l.vatRate), col.rate, ny, { size: 9.5, color: INK, align: "right" });
    doc.text(money(l.vatCents), col.vat, ny, { size: 9.5, color: INK, align: "right" });
    doc.text(money(l.grossCents), col.gross - 8, ny, { size: 9.5, color: INK, align: "right" });
    y += h;
    doc.line(LEFT, y, RIGHT, y, { color: LINE });
  }

  // --- Totals ----------------------------------------------------------------------------------------------
  const totalsX = LEFT + WIDTH / 2 + 16;
  if (d.totals) {
    room(d.totals.groups.length * 30 + 40);
    y += 16;
    for (const g of d.totals.groups) {
      doc.text(t.netAt(percent(g.vatRate)), totalsX, y, { size: 9.5, color: MUTED });
      doc.text(money(g.netCents), RIGHT - 8, y, { size: 9.5, color: INK, align: "right" });
      y += 15;
      doc.text(t.vatAt(percent(g.vatRate)), totalsX, y, { size: 9.5, color: MUTED });
      doc.text(money(g.vatCents), RIGHT - 8, y, { size: 9.5, color: INK, align: "right" });
      y += 15;
    }
    y -= 4;
    doc.line(totalsX, y, RIGHT, y, { width: 1.2, color: INK });
    y += 18;
    doc.text(t.total, totalsX, y, { size: 11.5, bold: true, color: INK });
    doc.text(money(d.totals.grossCents), RIGHT - 8, y, { size: 11.5, bold: true, color: INK, align: "right" });
    y += 12;
  } else {
    room(50);
    y += 18;
    doc.text(t.total, totalsX, y, { size: 11.5, bold: true, color: INK });
    doc.text(t.toBeConfirmed, RIGHT - 8, y, { size: 11.5, color: INK, align: "right" });
    y += 12;
  }

  // --- What happens with the money, and what this paper is --------------------------------------------------
  const para = (text: string, o: { color?: Rgb; bold?: boolean } = {}) => {
    const lines = doc.wrap(text, 9.5, WIDTH);
    room(lines.length * 13 + 8);
    for (const l of lines) {
      doc.text(l, LEFT, y, { size: 9.5, color: o.color ?? INK, bold: o.bold });
      y += 13;
    }
  };
  y += 22;
  if (d.kind === "invoice") {
    para(d.paidAt ? t.paidOn(date(d.paidAt)) : t.notPaidYet, { bold: true });
  } else {
    if (!d.totals) para(t.totalOpen);
    else if (d.paidAt) para(t.paidOn(date(d.paidAt)), { bold: true });
    else if (d.bank) {
      para(t.payBy);
      y += 6;
      const rows: [string, string][] = [
        [t.bank.holder, d.bank.holder],
        [t.bank.iban, formatIbanGroups(d.bank.iban)],
        [t.bank.bic, d.bank.bic],
        [t.bank.bank, d.bank.bankName],
        [t.bank.amount, money(d.totals.grossCents)],
        [t.bank.reference, d.orderRef],
      ].filter(([, v]) => v) as [string, string][];
      room(rows.length * 15 + 8);
      for (const [k, v] of rows) {
        doc.text(k, LEFT, y, { size: 9.5, color: MUTED });
        doc.text(v, LEFT + 130, y, { size: 9.5, color: INK, bold: k === t.bank.reference || k === t.bank.amount });
        y += 15;
      }
    } else para(t.notPaidYet);
    y += 8;
    para(t.notTaxDocument, { color: MUTED });
  }

  // --- Foot of every page: who issued it, how to reach them, the page number ---------------------------------
  const legal = [d.seller.name, ...d.seller.lines, d.seller.regNo ? `${t.regNo} ${d.seller.regNo}` : "", d.seller.vatId ? `${t.vatId} ${d.seller.vatId}` : ""]
    .filter(Boolean)
    .join(" · ");
  const reach = [d.seller.email, d.seller.phone, d.seller.web].filter(Boolean).join(" · ");
  doc.eachPage((n, of) => {
    doc.line(LEFT, 790, RIGHT, 790, { color: LINE });
    let fy = 803;
    for (const l of doc.wrap(legal, 7.5, WIDTH - 70)) {
      doc.text(l, LEFT, fy, { size: 7.5, color: MUTED });
      fy += 10;
    }
    doc.text(reach, LEFT, fy, { size: 7.5, color: MUTED });
    doc.text(t.page(n, of), RIGHT, 803, { size: 7.5, color: MUTED, align: "right" });
  });

  return doc.bytes();
}
