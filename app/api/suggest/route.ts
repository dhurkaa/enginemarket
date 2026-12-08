import { NextResponse, type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { queryPublicStock } from "@/lib/inventory/repo";
import { displayCode, enginePath, splitFamily } from "@/lib/format";
import { serverError } from "@/lib/api";
import { matchCars } from "@/lib/inventory/cars";
import { withStock, type CarResult } from "@/lib/inventory/car-stock";

export const dynamic = "force-dynamic";

export type SuggestBody = { q: string; items: Suggestion[]; total: number; cars: CarResult[] };

export interface Suggestion {
  id: string;
  code: string;
  maker: string;
  series: string | null;
  kind: string | null;
  href: string;
}

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 40);
  if (q.length < 2) return NextResponse.json({ q, items: [], total: 0, cars: [] });
  try {
    const tk = await getTranslations("kind");
    const [page, cars] = await Promise.all([queryPublicStock({ q, sort: "relevance", page: 1 }), withStock(matchCars(q, 4))]);
    const items: Suggestion[] = page.items.slice(0, 6).map((e) => ({
      id: e.id,
      code: displayCode(e.code),
      maker: e.manufacturer,
      series: splitFamily(e.family).series,
      kind: e.listingKind.value ? tk(e.listingKind.value) : null,
      href: enginePath(e),
    }));
    return NextResponse.json({ q, items, total: page.total, cars } satisfies SuggestBody, { headers: { "Cache-Control": "public, max-age=30" } });
  } catch (err) {
    return serverError(err);
  }
}
