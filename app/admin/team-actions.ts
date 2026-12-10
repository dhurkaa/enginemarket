"use server";

import { redirect } from "next/navigation";
import { audit } from "@/lib/db";
import { requireAdmin, requirePermission } from "@/lib/auth";
import { cleanQuery, deleteFilter, isFilterScope, saveFilter, type FilterScope } from "@/lib/admin/saved-filters";
import { assign, deleteTemplate, saveTemplate, sendMessage, type Assignable } from "@/lib/admin/team";
import { getEngineForAdmin, setPublication } from "@/lib/inventory/repo";
import { importPriceSheet, MAX_SHEET_BYTES, SheetError, type ImportResult } from "@/lib/inventory/price-import";
import { publishProblems } from "@/lib/inventory/rules";
import { can, type Permission } from "@/lib/permissions";

// What the team does across the admin's lists and records: saved views, bulk changes to listings, the price
// sheet, assignment, reply templates and messages to customers. Each action checks its own permission.

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const LIST_PATH: Record<FilterScope, string> = { inventory: "/admin/inventory", orders: "/admin/orders", leads: "/admin/leads" };
const LIST_READ: Record<FilterScope, Permission> = { inventory: "inventory.read", orders: "orders.read", leads: "leads.read" };

/** Back to a list with its filters and one more thing to say. Only that list's own filters are carried. */
function toList(scope: FilterScope, query: string, extra: Record<string, string> = {}): never {
  const q = new URLSearchParams(cleanQuery(scope, query));
  for (const [k, v] of Object.entries(extra)) q.set(k, v);
  const s = q.toString();
  redirect(s ? `${LIST_PATH[scope]}?${s}` : LIST_PATH[scope]);
}

// --- Saved views ------------------------------------------------------------------------------------------------

export async function saveViewAction(fd: FormData) {
  const scope = str(fd, "scope");
  if (!isFilterScope(scope)) redirect("/admin");
  const user = await requirePermission(LIST_READ[scope]);
  const query = str(fd, "query");
  const result = await saveFilter(user.id, scope, str(fd, "name"), query);
  toList(scope, query, { view: result });
}

export async function deleteViewAction(fd: FormData) {
  const scope = str(fd, "scope");
  if (!isFilterScope(scope)) redirect("/admin");
  const user = await requirePermission(LIST_READ[scope]);
  await deleteFilter(user.id, str(fd, "id"));
  toList(scope, str(fd, "query"), { view: "removed" });
}

// --- Bulk changes to listings -----------------------------------------------------------------------------------

const BULK_OPS = ["publish", "archive", "unpublish"] as const;
type BulkOp = (typeof BULK_OPS)[number];

/**
 * Publishes, archives or unpublishes the ticked listings. Each listing is judged on its own: one that may
 * not be published (the same rules as the single "Publish" button) is left as it is and named afterwards.
 */
export async function bulkInventoryAction(fd: FormData) {
  const user = await requirePermission("inventory.publish");
  const query = str(fd, "query");
  const op = str(fd, "op") as BulkOp;
  const ids = [...new Set(fd.getAll("ids").map(String))].filter((id) => /^em-\d{4,9}$/.test(id)).slice(0, 200);
  if (!BULK_OPS.includes(op)) toList("inventory", query, { bulk: "op" });
  if (!ids.length) toList("inventory", query, { bulk: "none" });
  const done: string[] = [];
  const blocked: string[] = [];
  for (const id of ids) {
    const e = await getEngineForAdmin(id);
    if (!e) continue;
    const target = op === "publish" ? "published" : op === "archive" ? "archived" : "draft";
    if (e.publication === target) continue;
    if (op === "publish" && publishProblems(e).length) {
      blocked.push(id);
      continue;
    }
    await setPublication(id, target);
    await audit(user.email, `engine.${op}`, "engine", id, { bulk: true });
    done.push(id);
  }
  toList("inventory", query, { bulk: op, done: String(done.length), ...(blocked.length ? { blocked: blocked.slice(0, 40).join(",") } : {}) });
}

// --- The price sheet --------------------------------------------------------------------------------------------

export interface ImportState {
  error?: string;
  result?: ImportResult;
  /** The sheet as read in the first step, handed back so that the second step applies exactly what was shown. */
  sheet?: string;
}

/** Step one shows what a sheet would change; step two, with the same text, applies it. */
export async function importSheetAction(_prev: ImportState, fd: FormData): Promise<ImportState> {
  const user = await requirePermission("inventory.write");
  const apply = str(fd, "step") === "apply";
  let sheet = String(fd.get("sheet") ?? "");
  const file = fd.get("file");
  if (!apply && file instanceof File && file.size > 0) {
    if (file.size > MAX_SHEET_BYTES) return { error: "The file is larger than 512 KB. Split it into smaller files." };
    sheet = await file.text();
  }
  if (!sheet.trim()) return { error: "Choose a CSV file, or paste the sheet into the box." };
  try {
    const result = await importPriceSheet(sheet, user.email, apply);
    return { result, sheet: result.applied ? undefined : sheet };
  } catch (err) {
    if (err instanceof SheetError) return { error: err.message };
    throw err;
  }
}

// --- Assignment, templates, messages --------------------------------------------------------------------------------

const RECORD: Record<Assignable, { path: string; write: Permission }> = {
  order: { path: "/admin/orders", write: "orders.manage" },
  lead: { path: "/admin/leads", write: "leads.write" },
};
const isAssignable = (v: string): v is Assignable => v === "order" || v === "lead";

export async function assignAction(fd: FormData) {
  const entity = str(fd, "entity");
  if (!isAssignable(entity)) redirect("/admin");
  const user = await requirePermission(RECORD[entity].write);
  const id = str(fd, "id");
  const to = str(fd, "to");
  const ok = await assign(entity, id, to === "" ? null : to === "me" ? user.id : to, user.email);
  redirect(`${RECORD[entity].path}/${id}?${ok ? "assigned=1" : "error=" + encodeURIComponent("That person or record no longer exists.")}`);
}

const MESSAGE_PROBLEM: Record<string, string> = {
  subject: "Write a subject for the message.",
  body: "Write the message.",
  unfilled: "The text still holds a placeholder in braces such as {name}. Replace it before sending.",
  erased: "This customer's personal data has been removed; they can no longer be written to.",
  not_found: "The record no longer exists.",
};

export async function sendMessageAction(fd: FormData) {
  const entity = str(fd, "entity");
  if (!isAssignable(entity)) redirect("/admin");
  const user = await requirePermission(RECORD[entity].write);
  const id = str(fd, "id");
  const problem = await sendMessage(entity, id, { subject: str(fd, "subject"), body: String(fd.get("body") ?? "") }, user.email);
  redirect(`${RECORD[entity].path}/${id}?${problem ? "error=" + encodeURIComponent(MESSAGE_PROBLEM[problem]) : "message=1"}#timeline`);
}

const TEMPLATE_PROBLEM: Record<string, string> = {
  name: "Give the template a name.",
  subject: "Give the template a subject line.",
  body: "Write the template's text.",
  taken: "Another template already has that name.",
};

export async function templateAction(fd: FormData) {
  const user = await requireAdmin();
  if (!can(user.role, "leads.write") && !can(user.role, "orders.manage")) redirect("/admin?denied=leads.write");
  const op = str(fd, "op");
  if (op === "delete") {
    await deleteTemplate(str(fd, "id"), user.email);
    redirect("/admin/templates?saved=deleted");
  }
  const problem = await saveTemplate({ id: str(fd, "id") || undefined, name: str(fd, "name"), subject: str(fd, "subject"), body: String(fd.get("body") ?? "") }, user.email);
  redirect(problem ? `/admin/templates?error=${encodeURIComponent(TEMPLATE_PROBLEM[problem])}` : "/admin/templates?saved=1");
}
