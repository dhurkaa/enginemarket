import { NextResponse } from "next/server";
import { currentAdmin } from "@/lib/auth";
import { confirmationPdf, pdfResponse } from "@/lib/documents/service";
import { getOrderById } from "@/lib/orders/service";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/** The order's confirmation as a PDF, for staff who may read orders. */
export async function GET(_req: Request, ctx: RouteContext<"/admin/orders/[id]/confirmation">) {
  const user = await currentAdmin();
  if (!user) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  if (!can(user.role, "orders.read")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const o = await getOrderById(id);
  const file = o ? await confirmationPdf(o) : null;
  if (!file) return NextResponse.json({ error: "not found" }, { status: 404 });
  return pdfResponse(file);
}
