import { NextResponse, type NextRequest } from "next/server";
import { currentAdmin } from "@/lib/auth";
import { adminSearch } from "@/lib/admin/overview";
import { can } from "@/lib/permissions";
import { serverError } from "@/lib/api";

export const dynamic = "force-dynamic";

/** Command palette search: GET /admin/search?q=. Signed-in admins only; each kind needs its read permission. */
export async function GET(req: NextRequest) {
  const user = await currentAdmin();
  if (!user) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  try {
    const hits = await adminSearch(req.nextUrl.searchParams.get("q") ?? "", {
      inventory: can(user.role, "inventory.read"),
      orders: can(user.role, "orders.read"),
      leads: can(user.role, "leads.read"),
    });
    return NextResponse.json({ hits }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return serverError(err);
  }
}
