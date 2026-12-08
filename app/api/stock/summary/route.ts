import { NextResponse, type NextRequest } from "next/server";
import { getPublicEnginesByIds } from "@/lib/inventory/repo";
import { summarise } from "@/lib/inventory/summary";
import { serverError } from "@/lib/api";

export const dynamic = "force-dynamic";

/** Card data for the listings a visitor saved or viewed: GET /api/stock/summary?ids=em-0001,em-0017 */
export async function GET(req: NextRequest) {
  const ids = (req.nextUrl.searchParams.get("ids") ?? "")
    .slice(0, 600)
    .split(",")
    .map((s) => s.trim());
  try {
    const items = (await getPublicEnginesByIds(ids)).map(summarise);
    return NextResponse.json({ items }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return serverError(err);
  }
}
