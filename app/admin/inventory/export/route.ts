import { NextResponse, type NextRequest } from "next/server";
import { site } from "@/config/site";
import { currentAdmin } from "@/lib/auth";
import { audit } from "@/lib/db";
import { COLUMNS, sheetRow, toCsv } from "@/lib/inventory/price-sheet.mjs";
import { ADMIN_SORTS, sheetRowsForAdmin, type AdminSort } from "@/lib/inventory/repo";
import { PUBLICATIONS, STOCK_STATUSES } from "@/lib/inventory/types";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/**
 * The listings of the inventory list's current filters as a price sheet (CSV): the same columns the import
 * reads, plus each listing's publication state. Fill in the prices and import it again.
 */
export async function GET(req: NextRequest) {
  const user = await currentAdmin();
  if (!user) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  if (!can(user.role, "inventory.read")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const sp = req.nextUrl.searchParams;
  const sort = sp.get("sort") ?? "";
  const rows = await sheetRowsForAdmin({
    q: sp.get("q")?.trim().slice(0, 60) || undefined,
    publication: PUBLICATIONS.includes(sp.get("publication") as never) ? (sp.get("publication") as string) : undefined,
    stock: STOCK_STATUSES.includes(sp.get("stock") as never) ? (sp.get("stock") as string) : undefined,
    flagged: sp.get("flagged") === "1",
    sort: (sort in ADMIN_SORTS ? sort : "id") as AdminSort,
    dir: sp.get("dir") === "desc" ? "desc" : "asc",
  });
  const csv = toCsv([[...COLUMNS, "publication"], ...rows.map((r) => [...sheetRow(r, site.url), r.is_example ? "example" : r.publication])]);
  await audit(user.email, "inventory.export", "inventory", null, { rows: rows.length });
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="enginemarket-inventory-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
