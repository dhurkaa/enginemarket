import { NextResponse, type NextRequest } from "next/server";
import { currentAdmin } from "@/lib/auth";
import { audit } from "@/lib/db";
import { toCsv } from "@/lib/inventory/price-sheet.mjs";
import { pricingPage, PRICING_SORTS, type PricingFilter, type PricingSort } from "@/lib/inventory/pricing";
import { CONDITIONS, LISTING_KINDS } from "@/lib/inventory/types";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

const eur = (cents: number | null) => (cents == null ? "" : (cents / 100).toFixed(2).replace(".", ","));

/**
 * The pricing table's current filters as CSV: configuration, the private supplier cost, the public
 * starting price and who last set it. For the business's own records — it holds supplier costs, so it is
 * as confidential as the admin itself.
 */
export async function GET(req: NextRequest) {
  const user = await currentAdmin();
  if (!user) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  if (!can(user.role, "inventory.read")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const sp = req.nextUrl.searchParams;
  const sort = sp.get("sort") ?? "";
  const filter: PricingFilter = {
    q: sp.get("q")?.trim().slice(0, 60) || undefined,
    make: sp.get("make")?.trim().slice(0, 60) || undefined,
    kind: LISTING_KINDS.includes(sp.get("kind") as never) ? (sp.get("kind") as string) : undefined,
    condition: CONDITIONS.includes(sp.get("condition") as never) ? (sp.get("condition") as string) : undefined,
    supplierId: /^\d+$/.test(sp.get("supplier") ?? "") ? Number(sp.get("supplier")) : undefined,
    missing: sp.get("missing") === "1",
    sort: (sort in PRICING_SORTS ? sort : "code") as PricingSort,
    dir: sp.get("dir") === "desc" ? "desc" : "asc",
  };
  const page = await pricingPage(filter, 1, 10000);
  const head = [
    "id",
    "engine",
    "configuration",
    "condition",
    "publication",
    "supplier_cost_eur",
    "best_offer_eur",
    "preferred_supplier",
    "starting_price_eur",
    "fixed_price_eur",
    "updated",
    "updated_by",
    "notes",
  ];
  const rows = page.items.map((r) => [
    r.id,
    `${r.manufacturer} ${r.code}`,
    r.listingKind.replace(/_/g, " "),
    r.condition,
    r.isExample ? "example" : r.publication,
    eur(r.supplierCostCents),
    eur(r.bestOfferCents),
    r.preferredSupplierName ?? "",
    eur(r.startingPriceCents),
    r.fixedPriceEur != null ? String(r.fixedPriceEur).replace(".", ",") : "",
    r.startingUpdatedAt?.slice(0, 10) ?? "",
    r.startingUpdatedBy ?? "",
    r.notes ?? "",
  ]);
  await audit(user.email, "pricing.export", "inventory", null, { rows: rows.length });
  return new NextResponse(toCsv([head, ...rows]), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="enginemarket-pricing-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
