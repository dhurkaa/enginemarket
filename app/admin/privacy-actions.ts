"use server";

import { redirect } from "next/navigation";
import { requirePermission, requireSession, stepUpFresh } from "@/lib/auth";
import { EraseBlocked, eraseCustomer, normaliseEmail } from "@/lib/privacy";

const PAGE = "/admin/privacy";
const to = (params: Record<string, string>) => `${PAGE}?${new URLSearchParams(params).toString()}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Erases one customer's personal data. Needs the permission, a password re-entered in the last few minutes,
 * and the address typed a second time. The result page carries counts, never the address.
 */
export async function eraseCustomerAction(fd: FormData) {
  const user = await requirePermission("customers.privacy");
  const s = await requireSession();
  const email = normaliseEmail(String(fd.get("email") ?? ""));
  const typed = normaliseEmail(String(fd.get("confirm") ?? ""));
  if (!stepUpFresh(s)) redirect(to({ error: "Confirm your password first, then repeat the erasure." }));
  if (!email || typed !== email) redirect(to({ email, error: "The address typed to confirm does not match. Nothing was erased." }));

  let done: string;
  try {
    const r = await eraseCustomer(email, user.email);
    done = [
      plural(r.enquiries, "enquiry", "enquiries"),
      `${plural(r.ordersRemoved, "order")} emptied`,
      `${plural(r.ordersKept, "paid order")} kept as accounting records without contact details`,
      `${plural(r.reviews, "review")}, ${plural(r.notes, "staff note")} and ${plural(r.mails, "stored mail")} deleted`,
      ...(r.holdsReleased ? [`${plural(r.holdsReleased, "quote hold")} released`] : []),
    ].join(" · ");
  } catch (err) {
    if (err instanceof EraseBlocked) redirect(to({ email, error: `Nothing was erased: ${err.orders.join(", ")} still in progress. Complete or cancel first, then erase.` }));
    throw err;
  }
  redirect(to({ done }));
}
