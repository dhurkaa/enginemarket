import { NextResponse, type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { queryPublicStock } from "@/lib/inventory/repo";
import { displayCode, enginePath, splitFamily } from "@/lib/format";
import { serverError } from "@/lib/api";

export const dynamic = "force-dynamic";

export interface Suggestion {
  id: string;
  code: string;
  maker: string;
  series: string | null;
  kind: string | null;
  href: string;
}

/**
 * GET /api/suggest?q=b58 — up to six published listings for the code finder. The same query as the
 * inventory page, so a suggestion never shows what the inventory would not.
 */
export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 40);
  if (q.length < 2) return NextResponse.json({ q, items: [], total: 0 });
  try {
    const tk = await getTranslations("kind");
    const page = await queryPublicStock({ q, sort: "relevance", page: 1 });
    const items: Suggestion[] = page.items.slice(0, 6).map((e) => ({
      id: e.id,
      code: displayCode(e.code),
      maker: e.manufacturer,
      series: splitFamily(e.family).series,
      kind: e.listingKind.value ? tk(e.listingKind.value) : null,
      href: enginePath(e),
    }));
    return NextResponse.json({ q, items, total: page.total }, { headers: { "Cache-Control": "public, max-age=30" } });
  } catch (err) {
    return serverError(err);
  }
}
