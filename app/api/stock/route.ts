import { NextResponse, type NextRequest } from "next/server";
import { queryPublicStock } from "@/lib/inventory/repo";
import { parseStockQuery } from "@/lib/inventory/query";
import { serverError } from "@/lib/api";

export const dynamic = "force-dynamic";

/** GET /api/stock?q=&make=&fuel=&kind=&availability=&sort=&page= — published listings only. */
export async function GET(req: NextRequest) {
  try {
    const page = await queryPublicStock(parseStockQuery(req.nextUrl.searchParams));
    return NextResponse.json(page, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return serverError(err);
  }
}
