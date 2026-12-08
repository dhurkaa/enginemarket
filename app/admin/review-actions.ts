"use server";

import { redirect, unstable_rethrow } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { moderateReview, ReviewError } from "@/lib/reviews/service";
import { REJECT_REASONS, type RejectReason } from "@/lib/validation";
import { log } from "@/lib/log";

export async function reviewAction(fd: FormData) {
  const user = await requirePermission("reviews.moderate");
  const id = String(fd.get("id") ?? "");
  const op = String(fd.get("op") ?? "");
  const back = String(fd.get("back") ?? "pending");
  const go = (k: "saved" | "error", msg: string) => redirect(`/admin/reviews?${new URLSearchParams({ status: back, [k]: msg }).toString()}`);
  const reason = String(fd.get("reason") ?? "") as RejectReason;
  if (op !== "publish" && op !== "reject") go("error", "Unknown action.");
  if (op === "reject" && !REJECT_REASONS.includes(reason)) go("error", "Choose why the review is not published: the buyer is told the reason.");
  try {
    await moderateReview(id, user.email, op as "publish" | "reject", op === "reject" ? reason : null);
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof ReviewError) go("error", "The review has changed in the meantime (the buyer may have taken it down). Reload the page.");
    log.error("admin review action failed", err);
    go("error", "Something failed on the server; nothing was changed. Try again.");
  }
  revalidatePath("/", "layout");
  go("saved", op === "publish" ? "Published. It now shows on the reviews page." : "Not published. The buyer sees the reason on their order page.");
}
