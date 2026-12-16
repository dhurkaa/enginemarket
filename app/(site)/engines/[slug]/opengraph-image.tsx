import { pageLocale } from "@/i18n/server";
import { ImageResponse } from "next/og";
import { getTranslations } from "next-intl/server";
import { engineBySlug } from "@/lib/inventory/public";
import { displayCode, formatEur, splitFamily } from "@/lib/format";
import { shareImageSource } from "@/lib/seo/share-image";

// The picture shown when a listing is shared: its photograph, maker, engine code and what it is. A price is
// drawn only when the listing has a verified one, exactly as on the page.

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "The engine as listed on EngineMarket: photograph, maker and engine code";

type Params = { slug: string };

export default async function EngineShareImage({ params }: { params: Params | Promise<Params> }) {
  const locale = await pageLocale();
  const { slug } = await params;
  const e = await engineBySlug(slug);
  if (!e) return new Response("Not found", { status: 404 });
  const tk = await getTranslations("kind");
  const tp = await getTranslations("pdp");
  const kind = e.listingKind.value ? tk(e.listingKind.value) : null;
  const { series, detail } = splitFamily(e.family);
  const picture = await shareImageSource(e.photos[0]?.url ?? null);
  const tpr = await getTranslations("pricing");
  const price = e.price
    ? e.price.vatShown && e.price.vatIncluded
      ? tp("priceVat", { price: formatEur(e.price.amountEur, locale) })
      : formatEur(e.price.amountEur, locale)
    : e.startingPriceCents != null
      ? tpr("from", { price: formatEur(e.startingPriceCents / 100, locale) })
      : null;
  const code = displayCode(e.code);

  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", background: "#0E1012", color: "#F2F4F5" }}>
      <div style={{ width: picture ? 560 : 1200, display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "56px 0 56px 64px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <svg width="36" height="25" viewBox="0 0 34 24">
            <path d="M7.2 0h4.4L4.4 24H0z" fill="#E5313B" />
            <path d="M18.2 0h4.4l-7.2 24H11z" fill="#E5313B" />
            <path d="M29.2 0h4.4l-7.2 24H22z" fill="#E5313B" />
          </svg>
          <div style={{ display: "flex", fontSize: 30, fontWeight: 800, letterSpacing: -1.5 }}>EngineMarket</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 28, color: "#9AA1A7", letterSpacing: 2, textTransform: "uppercase" }}>{e.manufacturer}</div>
          <div style={{ display: "flex", fontSize: code.length > 9 ? 84 : 108, fontWeight: 800, lineHeight: 1.02, letterSpacing: -4 }}>{code}</div>
          <div style={{ display: "flex", fontSize: 30, color: "#C9CED2", marginTop: 14 }}>{[kind, series, detail].filter(Boolean).join(" · ")}</div>
        </div>
        <div style={{ display: "flex", fontSize: 34, fontWeight: 700, color: price ? "#F2F4F5" : "#9AA1A7" }}>{price ?? e.sku}</div>
      </div>
      {picture && (
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: picture.cutout ? "40px 48px 40px 0" : 0 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={picture.src} width={picture.cutout ? 592 : 640} height={picture.cutout ? 550 : 630} style={{ objectFit: picture.cutout ? "contain" : "cover" }} alt="" />
        </div>
      )}
    </div>,
    // A day, not forever: the photo, the price or the availability of a listing can change.
    { ...size, headers: { "Cache-Control": "public, max-age=86400" } },
  );
}
