"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import {
  adoptOffers,
  bulkAdjust,
  importSupplierSheet,
  MAX_OFFER_SHEET_BYTES,
  PricingError,
  saveSupplier,
  setOfferStatus,
  updateStewardship,
  type BulkPreviewRow,
  type OfferImportResult,
} from "@/lib/inventory/pricing";
import { BULK_OPS, type BulkOp } from "@/lib/inventory/pricing-rules.mjs";
import { parseEuros } from "@/lib/orders/pricing";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const back = (path: string, params: Record<string, string>) => {
  const q = new URLSearchParams(params).toString();
  redirect(q ? `${path}?${q}` : path);
};
const ids = (fd: FormData, name: string, pattern: RegExp, cap: number) => [...new Set(fd.getAll(name).map(String))].filter((v) => pattern.test(v)).slice(0, cap);

/**
 * One listing's starting price, typed straight into the pricing table. Each row is its own small form
 * (associated by the form attribute), so a row's Save sends exactly that row.
 */
export async function setStartingPriceAction(fd: FormData) {
  const user = await requirePermission("inventory.publish");
  const id = str(fd, "row");
  const query = str(fd, "query");
  if (!/^em-\d{4,9}$/.test(id)) back("/admin/pricing", { error: "Unknown listing." });
  const raw = str(fd, "starting_price_eur");
  const cents = raw ? parseEuros(raw) : null;
  if (raw && (cents == null || cents <= 0))
    back("/admin/pricing", { ...Object.fromEntries(new URLSearchParams(query)), error: `"${raw}" is not an amount above zero. ${id} was not changed.` });
  const r = await updateStewardship(id, { startingPriceCents: cents }, user.email, "manual");
  revalidatePath("/", "layout");
  back("/admin/pricing", { ...Object.fromEntries(new URLSearchParams(query)), ...(r.error ? { error: r.error } : { saved: id }) });
}

// --- Bulk changes: preview, then apply ---------------------------------------------------------------------

export interface BulkState {
  error?: string;
  rows?: BulkPreviewRow[];
  changed?: number;
  applied?: boolean;
  op?: string;
  value?: string;
  ids?: string[];
}

/**
 * Step one shows every ticked listing's current and proposed starting price; nothing is written. Step two,
 * on the administrator's confirmation, applies the same operation — each amount recomputed from the listing
 * as it is at that moment, under lock.
 */
export async function bulkPriceAction(_prev: BulkState, fd: FormData): Promise<BulkState> {
  const user = await requirePermission("inventory.publish");
  const apply = str(fd, "step") === "apply";
  const op = str(fd, "op");
  const value = str(fd, "value").replace(",", ".");
  const picked = ids(fd, "ids", /^em-\d{4,9}$/, 500);
  if (!(BULK_OPS as readonly string[]).includes(op)) return { error: "Choose what to do with the ticked listings." };
  if (!picked.length) return { error: "Tick the listings to change first." };
  if (!value || !Number.isFinite(Number(value))) return { error: "Enter the number for this change (a percentage or a euro amount)." };
  const { rows, changed } = await bulkAdjust(picked, op as BulkOp, Number(value), user.email, apply);
  if (apply) {
    revalidatePath("/", "layout");
    return { rows, changed, applied: true, op, value };
  }
  return { rows, changed, op, value, ids: picked };
}

// --- Offers ------------------------------------------------------------------------------------------------

export async function offerStatusAction(fd: FormData) {
  const user = await requirePermission("inventory.publish");
  const op = str(fd, "op");
  const query = str(fd, "query");
  const picked = ids(fd, "offer_ids", /^\d{1,9}$/, 500).map(Number);
  const where = (params: Record<string, string>) => back("/admin/pricing/offers", { ...Object.fromEntries(new URLSearchParams(query)), ...params });
  if (!picked.length) where({ error: "Tick the offers first." });
  if (op === "approve" || op === "reject") {
    const n = await setOfferStatus(picked, op === "approve" ? "approved" : "rejected", user.email, str(fd, "note"));
    where({ done: String(n), op });
  }
  if (op === "adopt") {
    const { adopted, skipped } = await adoptOffers(picked, user.email, fd.get("overwrite") === "on");
    revalidatePath("/", "layout");
    where({ done: String(adopted), op, ...(skipped.length ? { skipped: skipped.slice(0, 10).join(" | ").slice(0, 1500) } : {}) });
  }
  where({ error: "Choose what to do with the ticked offers." });
}

// --- Suppliers ----------------------------------------------------------------------------------------------

export async function saveSupplierAction(fd: FormData) {
  const user = await requirePermission("inventory.write");
  const idRaw = str(fd, "supplier_id");
  const r = await saveSupplier(
    {
      id: /^\d+$/.test(idRaw) ? Number(idRaw) : undefined,
      name: str(fd, "name"),
      contact: str(fd, "contact"),
      notes: str(fd, "notes"),
      active: fd.get("active") === "on",
    },
    user.email,
  );
  back("/admin/pricing/suppliers", r.error ? { error: r.error } : { saved: "1" });
}

// --- Supplier price list import --------------------------------------------------------------------------------

export interface OfferImportState {
  error?: string;
  result?: OfferImportResult;
  sheet?: string;
  supplierId?: string;
  source?: string;
}

/** Step one reads the supplier's list and shows every row's match; step two files the offers for review. */
export async function importOffersAction(_prev: OfferImportState, fd: FormData): Promise<OfferImportState> {
  const user = await requirePermission("inventory.write");
  const apply = str(fd, "step") === "apply";
  const supplierId = str(fd, "supplier");
  const source = str(fd, "source").slice(0, 200);
  let sheet = String(fd.get("sheet") ?? "");
  const file = fd.get("file");
  if (!apply && file instanceof File && file.size > 0) {
    if (file.size > MAX_OFFER_SHEET_BYTES) return { error: "The file is larger than 512 KB. Split it into smaller files." };
    sheet = await file.text();
    if (!source) {
      // The document's name is the natural source reference.
      fd.set("source", file.name);
    }
  }
  if (!/^\d+$/.test(supplierId)) return { error: "Choose which supplier this price list came from." };
  if (!sheet.trim()) return { error: "Choose a CSV file, or paste the price list into the box." };
  try {
    const result = await importSupplierSheet(sheet, Number(supplierId), source || str(fd, "source") || "pasted sheet", user.email, apply);
    if (result.applied) await audit(user.email, "offer.import.sheet", "supplier", supplierId, { created: result.created, superseded: result.superseded, source });
    return { result, sheet: result.applied ? undefined : sheet, supplierId, source: source || str(fd, "source") };
  } catch (err) {
    if (err instanceof PricingError) return { error: err.message };
    throw err;
  }
}
