import "server-only";
import { site } from "@/config/site";
import { documentTexts } from "@/content/documents";
import { toLocale } from "@/i18n/config";
import { audit, getDb, type Queryable } from "@/lib/db";
import { log } from "@/lib/log";
import type { FullOrder } from "@/lib/orders/service";
import { documentFont } from "@/lib/pdf/embedded-font";
import { getSettings, type Settings } from "@/lib/settings";
import { buildDocument, sellerOf, type OrderDocument } from "./model";
import { renderDocument } from "./render";

// Order documents: the order confirmation (produced on request from the order as it stands) and the invoice
// (issued once, when the order is paid, numbered, and kept as issued).
//
// Neither exists until the business's legal name, address and VAT ID are entered in the settings.

export type DocumentKind = "confirmation" | "invoice";

/** Statuses in which an order is a live agreement that a confirmation can confirm. */
const CONFIRMABLE = ["pending_confirmation", "awaiting_payment", "paid", "shipped", "delivered"];
/** Statuses in which an invoice may be issued: money has been received and not all returned. */
const INVOICEABLE = ["paid", "shipped", "delivered"];

export interface Invoice {
  id: string;
  orderId: string;
  number: string;
  issuedAt: string;
  issuedBy: string;
  data: OrderDocument;
}

export const sellerFrom = (s: Settings) => sellerOf(s.company, s.contact, { name: site.name, url: site.url });

/** Whether the business's details are complete enough for documents. */
export const documentsReady = (s: Settings) => sellerFrom(s) !== null;

const row = (r: Record<string, unknown>): Invoice => ({
  id: String(r.id),
  orderId: String(r.order_id),
  number: String(r.number),
  issuedAt: new Date(r.issued_at as string).toISOString(),
  issuedBy: String(r.issued_by),
  data: r.data as OrderDocument,
});

export async function invoiceOf(orderId: string): Promise<Invoice | null> {
  const db = await getDb();
  const { rows } = await db.query<Record<string, unknown>>("select id, order_id, number, issued_at, issued_by, data from invoices where order_id = $1", [orderId]);
  return rows.length ? row(rows[0]) : null;
}

/** Which documents an order has, for the pages that link to them. */
export async function documentsFor(o: Pick<FullOrder, "id" | "status" | "erased_at">, s: Settings): Promise<{ confirmation: boolean; invoice: Invoice | null; canIssue: boolean }> {
  const ready = documentsReady(s);
  const invoice = await invoiceOf(o.id);
  const live = !o.erased_at;
  return {
    confirmation: ready && live && CONFIRMABLE.includes(o.status),
    invoice,
    canIssue: ready && live && !invoice && INVOICEABLE.includes(o.status),
  };
}

/** The year an invoice belongs to: the calendar year where the business is, not the server's. */
const businessYear = (d: Date) => Number(new Intl.DateTimeFormat("en-CA", { timeZone: site.contact.timeZone, year: "numeric" }).format(d));

export class InvoiceError extends Error {
  constructor(public code: "not_ready" | "state" | "not_found") {
    super(code);
  }
}

/**
 * Issues the invoice for a paid order, or returns the one it already has. One invoice per order; numbers run
 * 1, 2, 3 … within a year with no gaps, because the number is taken in the transaction that stores the
 * invoice. Safe to call twice and from two places at once.
 */
export async function issueInvoice(orderId: string, actor: string): Promise<Invoice> {
  const settings = await getSettings();
  const seller = sellerFrom(settings);
  if (!seller) throw new InvoiceError("not_ready");
  const db = await getDb();
  const issued = await db.transaction(async (tx) => {
    // The order's row is the lock: two calls for one order wait for each other here.
    const locked = await tx.query<{ id: string }>("select id from orders where id = $1 for update", [orderId]);
    if (!locked.rows.length) throw new InvoiceError("not_found");
    const existing = await tx.query<Record<string, unknown>>("select id, order_id, number, issued_at, issued_by, data from invoices where order_id = $1", [orderId]);
    if (existing.rows.length) return { invoice: row(existing.rows[0]), fresh: false };

    const o = await orderIn(tx, orderId);
    if (!o) throw new InvoiceError("not_found");
    if (!INVOICEABLE.includes(o.status) || !o.paid_at || o.total_gross_cents == null || o.erased_at) throw new InvoiceError("state");

    const now = new Date();
    const year = businessYear(now);
    const counter = await tx.query<{ last: number }>(
      "insert into invoice_counters (year, last) values ($1, 1) on conflict (year) do update set last = invoice_counters.last + 1 returning last",
      [year],
    );
    const seq = counter.rows[0].last;
    const number = `${year}-${String(seq).padStart(4, "0")}`;
    const data = buildDocument(o, { kind: "invoice", seller, number, issuedAt: now, deliveryLabel: documentTexts[toLocale(o.locale)].delivery, currency: site.currency });
    const stored = await tx.query<Record<string, unknown>>(
      "insert into invoices (order_id, number, year, seq, issued_at, issued_by, data) values ($1,$2,$3,$4,$5,$6,$7) returning id, order_id, number, issued_at, issued_by, data",
      [orderId, number, year, seq, now.toISOString(), actor, JSON.stringify(data)],
    );
    await tx.query("insert into order_events (order_id, actor, type, from_status, to_status, data) values ($1,$2,'invoice_issued',$3,$3,$4)", [
      orderId,
      actor,
      o.status,
      JSON.stringify({ number }),
    ]);
    return { invoice: row(stored.rows[0]), fresh: true };
  });
  if (issued.fresh) await audit(actor, "invoice.issue", "order", orderId, { number: issued.invoice.number });
  return issued.invoice;
}

/** The order as the invoice needs it, read inside the transaction that holds its lock. */
async function orderIn(tx: Queryable, id: string) {
  const o = await tx.query<Record<string, unknown>>(
    `select id, ref, locale, status, customer_type, name, company, vat_id, ship_name, ship_street, ship_postcode, ship_town, ship_country, vin, vehicle, payment_method,
            shipping_gross_cents, shipping_vat_cents, total_gross_cents, bank_snapshot, created_at, paid_at, erased_at
       from orders where id = $1`,
    [id],
  );
  if (!o.rows.length) return null;
  const items = await tx.query<{ title: string; sku: string; unit_gross_cents: number; unit_vat_cents: number; vat_rate: number }>(
    "select title, sku, unit_gross_cents, unit_vat_cents, vat_rate from order_items where order_id = $1 order by position, id",
    [id],
  );
  const r = o.rows[0];
  return {
    ...(r as unknown as FullOrder),
    created_at: new Date(r.created_at as string).toISOString(),
    paid_at: r.paid_at ? new Date(r.paid_at as string).toISOString() : null,
    erased_at: r.erased_at ? new Date(r.erased_at as string).toISOString() : null,
    items: items.rows.map((i) => ({ ...i, vat_rate: Number(i.vat_rate) })),
  };
}

/**
 * Issues the invoice after a payment, if the business's details allow it. Never throws: a problem with a
 * document must not undo or hide a payment. Without it the order simply has no invoice yet, and staff can
 * issue one from the order's page.
 */
export async function issueInvoiceAfterPayment(orderId: string): Promise<void> {
  try {
    const settings = await getSettings();
    if (!documentsReady(settings)) return;
    await issueInvoice(orderId, "system");
  } catch (err) {
    if (err instanceof InvoiceError && err.code === "state") return;
    log.error("invoice could not be issued after payment", err, { orderId });
  }
}

export interface DocumentFile {
  filename: string;
  bytes: Buffer;
}

/** The invoice of an order as a PDF, exactly as issued; null when the order has none. */
export async function invoicePdf(orderId: string): Promise<DocumentFile | null> {
  const invoice = await invoiceOf(orderId);
  if (!invoice) return null;
  return { filename: `${site.name}-invoice-${invoice.number}.pdf`, bytes: renderDocument(invoice.data, documentFont()) };
}

/** The confirmation of an order as it stands now, as a PDF; null when there is nothing to confirm or the business's details are incomplete. */
export async function confirmationPdf(o: FullOrder): Promise<DocumentFile | null> {
  const settings = await getSettings();
  const seller = sellerFrom(settings);
  if (!seller || o.erased_at || !CONFIRMABLE.includes(o.status)) return null;
  // Dated by the order's last change, so that the same order gives the same file.
  const data = buildDocument(o, { kind: "confirmation", seller, issuedAt: o.updated_at, deliveryLabel: documentTexts[toLocale(o.locale)].delivery, currency: site.currency });
  return { filename: `${site.name}-order-${o.ref}.pdf`, bytes: renderDocument(data, documentFont()) };
}

export function pdfResponse(file: DocumentFile): Response {
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Length": String(file.bytes.length),
      "Content-Disposition": `inline; filename="${file.filename.replace(/[^A-Za-z0-9._-]/g, "_")}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
