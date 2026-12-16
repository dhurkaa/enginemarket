"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { audit, getDb } from "@/lib/db";
import { confirmEnrollment, login as doLogin, logout as doLogout, requirePermission, verifySecondFactor } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { addPhoto, deleteEngine, getEngineForAdmin, movePhoto, removePhoto, saveEngine, setPublication, setStockStatus, updatePhoto, type EngineInput } from "@/lib/inventory/repo";
import { publishProblems } from "@/lib/inventory/rules";
import {
  CONDITIONS,
  FUELS,
  LISTING_KINDS,
  PUBLICATIONS,
  STOCK_STATUSES,
  TEST_STATUSES,
  VERIFIABLE_FIELDS,
  VERIFICATIONS,
  type Engine,
  type EngineDocument,
  type FieldStatus,
  type Fitment,
  type InspectionCheck,
  type Verification,
} from "@/lib/inventory/types";
import { GRADES } from "@/config/site";
import { addLeadNote, LEAD_STATUSES, setLeadStatus, type LeadStatus } from "@/lib/leads/service";
import { PricingError, updateStewardship, type StewardshipPatch } from "@/lib/inventory/pricing";
import { parseEuros } from "@/lib/orders/pricing";
import { storeUpload, UploadError } from "@/lib/media";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const optStr = (fd: FormData, k: string) => str(fd, k) || null;
const optInt = (fd: FormData, k: string) => {
  const v = str(fd, k).replace(/[\s,.]/g, "");
  if (!v) return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : null;
};
const optNum = (fd: FormData, k: string) => {
  const v = str(fd, k).replace(",", ".");
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const oneOf = <T extends string>(list: readonly T[], v: string, fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);

async function heldBy(engineId: string): Promise<string | null> {
  const db = await getDb();
  const { rows } = await db.query<{ ref: string }>("select o.ref from allocations a join orders o on o.id = a.order_id where a.engine_id = $1", [engineId]);
  return rows[0]?.ref ?? null;
}
const back = (path: string, params: Record<string, string>) => `${path}?${new URLSearchParams(params).toString()}`;

export async function loginAction(_prev: { error?: string } | undefined, fd: FormData): Promise<{ error?: string }> {
  const parsed = z.object({ email: z.string().email(), password: z.string().min(1).max(200) }).safeParse({ email: str(fd, "email"), password: String(fd.get("password") ?? "") });
  if (!parsed.success) return { error: "Enter your email and password." };
  const r = await doLogin(parsed.data.email, parsed.data.password);
  if (!r.ok) return { error: r.reason === "throttled" ? "Too many attempts. Wait 15 minutes and try again." : "Email or password is not correct." };
  redirect(r.next);
}

export async function secondFactorAction(_prev: { error?: string } | undefined, fd: FormData): Promise<{ error?: string }> {
  const r = await verifySecondFactor(String(fd.get("code") ?? "").slice(0, 40));
  if (!r.ok) {
    if (r.reason === "no_session") redirect("/admin/login");
    return { error: r.reason === "throttled" ? "Too many attempts. Wait 15 minutes and try again." : "That code is not correct, or has been used already." };
  }
  redirect("/admin");
}

export async function enrollAction(_prev: { error?: string; recovery?: string[] } | undefined, fd: FormData): Promise<{ error?: string; recovery?: string[] }> {
  const r = await confirmEnrollment(String(fd.get("code") ?? "").slice(0, 12));
  if (!r.ok) {
    if (r.reason === "no_session") redirect("/admin/login");
    return {
      error: r.reason === "throttled" ? "Too many attempts. Wait 15 minutes and try again." : "That code does not match. Check the time on your phone and try the newest code.",
    };
  }
  return { recovery: r.recovery };
}

export async function logoutAction() {
  await doLogout();
  redirect("/admin/login");
}

export async function setLeadStatusAction(fd: FormData) {
  const user = await requirePermission("leads.write");
  const id = str(fd, "id");
  const status = oneOf(LEAD_STATUSES, str(fd, "status"), "new") as LeadStatus;
  await setLeadStatus(id, status, user.email);
  await audit(user.email, "lead.status", "lead", id, { status });
  revalidatePath(`/admin/leads/${id}`);
  revalidatePath("/admin/leads");
}

/**
 * The team's prepared quotation on a quote enquiry: final product price, delivery once the carrier has
 * priced it, VAT treatment and validity. Stored on the lead and audited; sending it to the customer stays
 * with the message form, and nothing here charges anyone — payment still runs through orders.
 */
export async function saveQuotationAction(fd: FormData) {
  const user = await requirePermission("leads.write");
  const id = str(fd, "id");
  const where = (params: Record<string, string>) => redirect(back(`/admin/leads/${id}`, params));
  const priceCents = parseEuros(str(fd, "price_eur"));
  if (priceCents == null || priceCents <= 0) where({ error: "The final product price must be an amount above zero." });
  const deliveryRaw = str(fd, "delivery_eur");
  const deliveryCents = deliveryRaw ? parseEuros(deliveryRaw) : null;
  if (deliveryRaw && (deliveryCents == null || deliveryCents < 0)) where({ error: `The delivery cost "${deliveryRaw}" is not an amount.` });
  const validUntil = str(fd, "valid_until");
  if (validUntil && !/^\d{4}-\d{2}-\d{2}$/.test(validUntil)) where({ error: "The validity date must be a date." });
  const quote = {
    priceCents,
    deliveryCents,
    supplierId: /^\d+$/.test(str(fd, "supplier")) ? Number(str(fd, "supplier")) : null,
    vatNote: str(fd, "vat_note").slice(0, 120) || null,
    validUntil: validUntil || null,
    by: user.email,
    at: new Date().toISOString(),
  };
  const db = await getDb();
  const { rows } = await db.query<{ details: unknown; status: string }>(
    `update leads set details = details || jsonb_build_object('quote', $2::jsonb), updated_at = now() where id = $1
      returning details, status`,
    [id, JSON.stringify(quote)],
  );
  if (!rows.length) redirect("/admin/leads");
  if (["new", "contacted"].includes(rows[0].status)) await setLeadStatus(id, "quoted", user.email);
  await audit(user.email, "lead.quote", "lead", id, { priceCents, deliveryCents, validUntil: quote.validUntil });
  revalidatePath(`/admin/leads/${id}`);
  redirect(`/admin/leads/${id}#quotation`);
}

export async function addLeadNoteAction(fd: FormData) {
  const user = await requirePermission("leads.write");
  const id = str(fd, "id");
  const body = str(fd, "body").slice(0, 4000);
  if (body) {
    await addLeadNote(id, user.email, body);
    await audit(user.email, "lead.note", "lead", id);
  }
  revalidatePath(`/admin/leads/${id}`);
}

function readFieldStatus(fd: FormData): FieldStatus {
  const out: FieldStatus = {};
  for (const f of VERIFIABLE_FIELDS) {
    const v = str(fd, `status_${f}`);
    if (v) out[f] = oneOf(VERIFICATIONS, v, "pending");
  }
  return out;
}

function readFitments(fd: FormData): Fitment[] {
  const out: Fitment[] = [];
  for (let i = 0; i < 40; i++) {
    const make = str(fd, `fit_make_${i}`);
    const model = str(fd, `fit_model_${i}`);
    if (!make || !model) continue;
    out.push({
      make,
      model,
      yearFrom: optInt(fd, `fit_from_${i}`),
      yearTo: optInt(fd, `fit_to_${i}`),
      note: optStr(fd, `fit_note_${i}`),
      status: oneOf(VERIFICATIONS, str(fd, `fit_status_${i}`), "pending") as Verification,
    });
  }
  return out;
}

function readInspection(fd: FormData): Engine["inspection"] {
  const compression = str(fd, "insp_compression")
    .split(/[;,\s]+/)
    .map((v) => Number(v.replace(",", ".")))
    .filter((n) => Number.isFinite(n) && n > 0);
  const checks: InspectionCheck[] = str(fd, "insp_checks")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [mark, label, note] = l.split("|").map((x) => x.trim());
      return { pass: /^(pass|ok|yes|y|✓)$/i.test(mark), label: label ?? mark, ...(note ? { note } : {}) };
    });
  const specMin = optNum(fd, "insp_spec_min");
  const specNominal = optNum(fd, "insp_spec_nominal");
  const measuredAt = optStr(fd, "insp_date");
  if (!compression.length && !checks.length && specMin == null && specNominal == null) return null;
  return { compressionBar: compression, specMinBar: specMin, specNominalBar: specNominal, measuredAt, checks };
}

function readDocuments(fd: FormData): EngineDocument[] {
  return str(fd, "documents")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [label, kind, url, status] = l.split("|").map((x) => x.trim());
      return {
        label,
        kind: oneOf(["inspection_report", "mileage_proof", "invoice", "photo_proof", "other"] as const, kind ?? "", "other"),
        url: url && /^(https?:\/\/|\/)/.test(url) ? url : null,
        status: oneOf(VERIFICATIONS, status ?? "", "pending") as Verification,
      };
    });
}

function readEngine(fd: FormData, prev: Engine | null): EngineInput {
  const donor = { make: optStr(fd, "donor_make"), model: optStr(fd, "donor_model"), year: optInt(fd, "donor_year"), vinLast6: optStr(fd, "donor_vin") };
  const flags = (prev?.reviewFlags ?? []).filter((_, i) => fd.get(`flag_resolve_${i}`) !== "on");
  const newFlag = str(fd, "flag_new");
  if (newFlag) flags.push({ field: str(fd, "flag_field") || "record", message: newFlag.slice(0, 600), raisedAt: new Date().toISOString() });
  const priceMode = str(fd, "price_mode") === "fixed" ? "fixed" : "on_request";
  const amount = optNum(fd, "price_eur");
  const vatInc = str(fd, "vat_included");
  const featuredRaw = optInt(fd, "featured");
  return {
    id: prev?.id,
    sku: str(fd, "sku") || prev?.sku,
    manufacturer: str(fd, "manufacturer"),
    code: str(fd, "code"),
    aliases: str(fd, "aliases")
      .split(",")
      .map((a) => a.trim())
      .filter(Boolean)
      .slice(0, 20),
    family: optStr(fd, "family"),
    listingKind: oneOf(LISTING_KINDS, str(fd, "listing_kind"), "unknown"),
    fuel: (FUELS as string[]).includes(str(fd, "fuel")) ? (str(fd, "fuel") as Engine["fuel"]) : null,
    displacementCc: optInt(fd, "displacement_cc") || null,
    powerKw: optInt(fd, "power_kw") || null,
    mileageKm: optInt(fd, "mileage_km"),
    condition: oneOf(CONDITIONS, str(fd, "condition"), "unknown"),
    testStatus: oneOf(TEST_STATUSES, str(fd, "test_status"), "unknown"),
    grade: (GRADES as readonly string[]).includes(str(fd, "grade")) ? (str(fd, "grade") as Engine["grade"]) : null,
    stockStatus: oneOf(STOCK_STATUSES, str(fd, "stock_status"), "on_request"),
    price: {
      mode: priceMode,
      amountEur: priceMode === "fixed" && amount != null && amount > 0 ? Math.round(amount * 100) / 100 : null,
      vatIncluded: vatInc === "yes" ? true : vatInc === "no" ? false : null,
      vatRate: (() => {
        const r = optNum(fd, "vat_rate");
        return r == null ? null : r > 1 ? r / 100 : r;
      })(),
    },
    donor: Object.values(donor).some((v) => v != null) ? donor : null,
    included: str(fd, "included")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean),
    inspection: readInspection(fd),
    documents: readDocuments(fd),
    fitments: readFitments(fd),
    fieldStatus: readFieldStatus(fd),
    reviewFlags: flags,
    clientNotes: optStr(fd, "client_notes"),
    internalNotes: optStr(fd, "internal_notes"),
    publication: oneOf(PUBLICATIONS, str(fd, "publication"), prev?.publication ?? "draft"),
    isExample: fd.get("is_example") === "on",
    reservable: fd.get("reservable") === "on",
    featured: featuredRaw,
  };
}

export async function saveEngineAction(fd: FormData) {
  const user = await requirePermission("inventory.write");
  const id = str(fd, "id");
  const prev = id ? await getEngineForAdmin(id) : null;
  if (id && !prev) redirect("/admin/inventory");
  const input = readEngine(fd, prev);
  let intent = str(fd, "intent");
  // Publishing and prices are commercial decisions: without inventory.publish they keep their saved values.
  if (!can(user.role, "inventory.publish")) {
    intent = "";
    input.publication = prev?.publication ?? "draft";
    input.price = prev?.price ?? { mode: "on_request", amountEur: null, vatIncluded: null, vatRate: null };
    for (const f of ["price", "vat"] as const) {
      if (prev?.fieldStatus[f]) input.fieldStatus[f] = prev.fieldStatus[f];
      else delete input.fieldStatus[f];
    }
  }
  const base = prev ? `/admin/inventory/${prev.id}` : "/admin/inventory/new";

  if (!input.manufacturer || !input.code) redirect(back(base, { error: "Manufacturer and engine code are required." }));
  if (input.price.mode === "fixed" && input.price.amountEur == null) redirect(back(base, { error: "A fixed price needs an amount above zero, or choose 'Price on request'." }));
  if (prev) {
    const held = await heldBy(prev.id);
    if (held && input.stockStatus !== prev.stockStatus) {
      redirect(back(base, { error: `This unit is held by order ${held}. Cancel or refund that order to put it back on sale.` }));
    }
  }

  if (intent === "publish") input.publication = "published";
  if (intent === "draft") input.publication = "draft";
  if (input.publication === "published") {
    // The publish rule sees the pricing as this save leaves it: the starting price typed into this very
    // form counts (it is written right after the listing is saved), not only the stored one.
    const typedStarting = can(user.role, "inventory.publish") ? (str(fd, "starting_price_eur") ? parseEuros(str(fd, "starting_price_eur")) : null) : undefined;
    const pricingPreview: Engine["pricing"] = {
      startingPriceCents: null,
      startingSource: null,
      startingUpdatedAt: null,
      startingUpdatedBy: null,
      supplierCostCents: null,
      preferredSupplierId: null,
      notes: null,
      ...(prev?.pricing ?? {}),
      ...(typedStarting === undefined ? {} : { startingPriceCents: typedStarting }),
    };
    const problems = publishProblems({ ...(prev ?? ({} as Engine)), ...input, pricing: pricingPreview, photos: prev?.photos ?? [] } as Engine);
    if (problems.length) {
      input.publication = prev?.publication === "published" || !prev ? "review" : prev.publication;
      const saved = await saveEngine(input);
      await audit(user.email, "engine.save", "engine", saved.id, { publication: saved.publication, blocked: problems });
      await savePricingFields(fd, saved, user);
      redirect(back(`/admin/inventory/${saved.id}`, { error: `Saved, but not published: ${problems.join(" ")}` }));
    }
  }
  const saved = await saveEngine(input);
  await audit(user.email, prev ? "engine.update" : "engine.create", "engine", saved.id, { publication: saved.publication });
  const priceError = await savePricingFields(fd, saved, user);
  revalidatePath("/", "layout");
  redirect(back(`/admin/inventory/${saved.id}`, priceError ? { error: priceError } : { saved: "1" }));
}

/**
 * The stewardship fields of the editor (public starting price, supplier cost, preferred supplier, notes).
 * They change through lib/inventory/pricing.ts so every amount lands in the audit log, and only for roles
 * that may publish: prices are commercial decisions, like the fixed price above.
 */
async function savePricingFields(fd: FormData, saved: Engine, user: { email: string; role: string }): Promise<string | null> {
  if (!can(user.role, "inventory.publish")) return null;
  const amount = (k: string): { cents: number | null; bad?: string } => {
    const raw = str(fd, k);
    if (!raw) return { cents: null };
    const cents = parseEuros(raw);
    return cents == null || cents <= 0 ? { cents: null, bad: raw } : { cents };
  };
  const starting = amount("starting_price_eur");
  const cost = amount("supplier_cost_eur");
  if (starting.bad) return `The starting price "${starting.bad}" is not an amount above zero. The other fields were saved.`;
  if (cost.bad) return `The supplier cost "${cost.bad}" is not an amount above zero. The other fields were saved.`;
  const supplierRaw = str(fd, "preferred_supplier");
  const patch: StewardshipPatch = {};
  if (starting.cents !== saved.pricing.startingPriceCents) patch.startingPriceCents = starting.cents;
  if (cost.cents !== saved.pricing.supplierCostCents) patch.supplierCostCents = cost.cents;
  const supplierId = /^\d+$/.test(supplierRaw) ? Number(supplierRaw) : null;
  if (supplierId !== saved.pricing.preferredSupplierId) patch.preferredSupplierId = supplierId;
  const notes = optStr(fd, "pricing_notes");
  if ((notes ?? null) !== (saved.pricing.notes ?? null)) patch.notes = notes;
  if (!Object.keys(patch).length) return null;
  try {
    const r = await updateStewardship(saved.id, patch, user.email, "editor");
    return r.error ?? null;
  } catch (err) {
    return err instanceof PricingError ? err.message : "The pricing fields could not be saved.";
  }
}

export async function quickStatusAction(fd: FormData) {
  const id = str(fd, "id");
  const op = str(fd, "op");
  const user = await requirePermission(["publish", "unpublish", "archive"].includes(op) ? "inventory.publish" : "inventory.write");
  const e = await getEngineForAdmin(id);
  if (!e) redirect("/admin/inventory");
  const held = await heldBy(id);
  if (held && ["sold", "available", "on_request"].includes(op)) {
    redirect(back(`/admin/inventory/${id}`, { error: `This unit is held by order ${held}. Change it through that order.` }));
  }
  if (op === "publish") {
    const problems = publishProblems(e);
    if (problems.length) redirect(back(`/admin/inventory/${id}`, { error: problems.join(" ") }));
    await setPublication(id, "published");
  } else if (op === "unpublish") await setPublication(id, "draft");
  else if (op === "archive") await setPublication(id, "archived");
  else if (op === "sold") await setStockStatus(id, "sold");
  else if (op === "available") await setStockStatus(id, "available");
  else if (op === "on_request") await setStockStatus(id, "on_request");
  await audit(user.email, `engine.${op}`, "engine", id);
  revalidatePath("/", "layout");
  redirect(back(`/admin/inventory/${id}`, { saved: "1" }));
}

export async function deleteEngineAction(fd: FormData) {
  const user = await requirePermission("inventory.publish");
  const id = str(fd, "id");
  if (str(fd, "confirm") !== id) redirect(back(`/admin/inventory/${id}`, { error: `Type ${id} to confirm the deletion.` }));
  await deleteEngine(id);
  await audit(user.email, "engine.delete", "engine", id);
  revalidatePath("/", "layout");
  redirect("/admin/inventory?deleted=1");
}

export async function uploadPhotosAction(fd: FormData) {
  const user = await requirePermission("inventory.write");
  const id = str(fd, "id");
  if (!(await getEngineForAdmin(id))) redirect("/admin/inventory");
  const files = fd.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
  const alt = str(fd, "alt");
  const errors: string[] = [];
  let n = 0;
  for (const f of files.slice(0, 20)) {
    try {
      const stored = await storeUpload(f);
      await addPhoto(id, { url: stored.url, blobId: stored.id, alt: alt || "", width: stored.width, height: stored.height });
      n++;
    } catch (err) {
      errors.push(`${f.name}: ${err instanceof UploadError ? err.message : "could not be processed."}`);
    }
  }
  await audit(user.email, "engine.photos.upload", "engine", id, { count: n });
  revalidatePath("/", "layout");
  redirect(back(`/admin/inventory/${id}`, errors.length ? { error: errors.join(" "), tab: "photos" } : { saved: "1", tab: "photos" }));
}

export async function photoAction(fd: FormData) {
  const user = await requirePermission("inventory.write");
  const id = str(fd, "id");
  const photoId = str(fd, "photo");
  const op = str(fd, "op");
  if (op === "up" || op === "down") await movePhoto(id, photoId, op === "up" ? -1 : 1);
  else if (op === "remove") await removePhoto(id, photoId);
  else if (op === "save") await updatePhoto(id, photoId, str(fd, "alt").slice(0, 300), oneOf(["view", "identification", "detail"] as const, str(fd, "role"), "view"));
  await audit(user.email, `engine.photo.${op}`, "engine", id, { photo: photoId });
  revalidatePath("/", "layout");
  redirect(back(`/admin/inventory/${id}`, { tab: "photos" }));
}
