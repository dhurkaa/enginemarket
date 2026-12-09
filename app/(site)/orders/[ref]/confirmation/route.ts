import { NextResponse } from "next/server";
import { confirmationPdf, pdfResponse } from "@/lib/documents/service";
import { orderToken } from "@/lib/orders/access";
import { getOrderForCustomer } from "@/lib/orders/service";

export const dynamic = "force-dynamic";

/**
 * The order's confirmation as a PDF, for the buyer. Reached with the order's cookie, like the order page
 * itself; anyone else gets "not found", whether or not the order exists.
 */
export async function GET(_req: Request, ctx: RouteContext<"/orders/[ref]/confirmation">) {
  const { ref } = await ctx.params;
  const o = await getOrderForCustomer(ref, await orderToken());
  const file = o ? await confirmationPdf(o) : null;
  if (!file) return new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" } });
  return pdfResponse(file);
}
