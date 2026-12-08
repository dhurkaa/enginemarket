import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { site } from "@/config/site";
import { getPublicEngineBySlug } from "@/lib/inventory/repo";
import { brandGroups, brandKey } from "@/lib/inventory/groups";
import { cutoutFor } from "@/lib/cutouts";
import { displayCode, enginePath, formatCc, formatEur, formatKm, formatNumber, kwToPs, splitFamily } from "@/lib/format";
import type { Shown, Verification } from "@/lib/inventory/types";
import { orderability } from "@/lib/orders/eligibility";
import { Gallery } from "@/components/gallery";
import { EngineActions } from "@/components/engine-actions";
import { ReviewSummary } from "@/components/reviews";
import { reviewStats } from "@/lib/reviews/service";
import { AddToCart } from "@/components/add-to-cart";
import { JsonLd, breadcrumbLd } from "@/components/json-ld";
import { Info } from "@/components/icons";
import { Crumbs } from "@/components/site-ui";
import { EngineAbout } from "@/components/engine-reference";
import { engineReference } from "@/content/engines.en";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const e = await getPublicEngineBySlug(slug);
  if (!e) return { title: "Not found", robots: { index: false } };
  const tk = await getTranslations("kind");
  const t = await getTranslations("pdp");
  const kind = e.listingKind.value ? tk(e.listingKind.value) : tk("unknown");
  const code = displayCode(e.code);
  const title = `${e.manufacturer} ${code} · ${kind}`;
  const description = t("metaDescription", { maker: e.manufacturer, code, kind: kind.toLowerCase() });
  const img = e.photos[0];
  return {
    title,
    description,
    alternates: { canonical: enginePath(e) },
    openGraph: {
      type: "website",
      title,
      description,
      url: enginePath(e),
      images: img ? [{ url: img.url, width: img.width ?? undefined, height: img.height ?? undefined, alt: img.alt }] : undefined,
    },
    twitter: { card: img ? "summary_large_image" : "summary", title, description },
  };
}

const d = (ms: number) => ({ ["--d" as string]: `${ms}ms` });

export default async function EnginePage({ params }: Props) {
  const { slug } = await params;
  const e = await getPublicEngineBySlug(slug);
  if (!e) notFound();
  if (e.slug !== slug) permanentRedirect(enginePath(e));

  const t = await getTranslations("pdp");
  const tk = await getTranslations("kind");
  const tc = await getTranslations("catalog");
  const ts = await getTranslations("specs");
  const kind = e.listingKind.value ? tk(e.listingKind.value) : null;
  const code = displayCode(e.code);
  const title = `${e.manufacturer} ${code}`;
  const url = `${site.url}${enginePath(e)}`;
  const { series, detail } = splitFamily(e.family);
  const order = await orderability(e);
  const brand = brandGroups([{ value: e.manufacturer, count: 1 }])[0];
  const about = engineReference(e.manufacturer, e.code);
  const stats = await reviewStats();

  const productLd: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: `${title}${kind ? ` ${kind.toLowerCase()}` : ""}`,
    sku: e.sku,
    mpn: e.code,
    brand: { "@type": "Brand", name: e.manufacturer },
    category: kind ?? "Engine parts",
    url,
    image: e.photos.slice(0, 6).map((p) => `${site.url}${p.url}`),
    description: [e.family, kind].filter(Boolean).join(" · "),
  };
  if (e.price) {
    productLd.offers = {
      "@type": "Offer",
      url,
      priceCurrency: site.currency,
      price: e.price.amountEur.toFixed(2),
      availability: `https://schema.org/${order.ok ? "InStock" : e.stockStatus === "sold" ? "SoldOut" : "LimitedAvailability"}`,
      seller: { "@type": "Organization", name: site.name },
    };
  }

  const source = (s: Verification) => (s === "verified" ? null : t(`source.${s}`));
  const extra: { label: string; value: string; note: string | null }[] = [];
  const add = <T,>(label: string, s: Shown<T>, fmt: (v: T) => string) => {
    if (s.value != null) extra.push({ label, value: fmt(s.value), note: source(s.status) });
  };
  add(ts("fuelLabel"), e.fuel, (v) => ts(`fuel.${v}`));
  add(ts("displacement"), e.displacementCc, (v) => formatCc(v));
  add(ts("power"), e.powerKw, (v) => `${formatNumber(v)} kW · ${kwToPs(v)} PS`);
  add(ts("mileage"), e.mileageKm, (v) => formatKm(v));
  add(ts("condition"), e.condition, (v) => ts(`conditions.${v}`));
  add(ts("tested"), e.testStatus, (v) => ts(`tests.${v}`));
  add(ts("grade"), e.grade, (v) => v);
  add(ts("included"), e.included, (v) => v.join(", "));

  const rows: { label: string; value: string; note?: string | null }[] = [
    { label: t("manufacturer"), value: e.manufacturer },
    { label: t("engineCode"), value: code, note: source(e.codeStatus) },
    ...(kind ? [{ label: t("productType"), value: kind }] : []),
    ...extra,
    { label: t("availability"), value: e.reservedUntil ? t("status.reserved") : t(`status.${e.stockStatus}`) },
    ...(e.price
      ? [{ label: t("price"), value: e.price.vatShown && e.price.vatIncluded ? t("priceVat", { price: formatEur(e.price.amountEur) }) : formatEur(e.price.amountEur) }]
      : []),
  ];
  const ask = (type: string) => `/contact?type=${type}&engine=${encodeURIComponent(e.id)}`;
  const label = `${e.manufacturer} ${code}`;

  return (
    <main>
      <JsonLd data={productLd} />
      <JsonLd
        data={breadcrumbLd(site.url, [
          { name: t("engines"), path: "/engines" },
          { name: brand.label, path: `/engines?brand=${brandKey(e.manufacturer)}` },
          { name: code, path: enginePath(e) },
        ])}
      />
      <div className="wrap">
        <Crumbs
          label={t("breadcrumb")}
          items={[
            { href: "/engines", label: t("engines") },
            { href: `/engines?brand=${brandKey(e.manufacturer)}`, label: e.manufacturer },
            { label: code },
          ]}
        />

        <div className="pdp">
          <div style={{ minWidth: 0 }}>
            <Gallery title={title} caption={t("photos")} photos={e.photos.map((p) => ({ url: p.url, alt: p.alt, cut: cutoutFor(p.url) }))} />
          </div>

          <section className="pdp__info seq" aria-labelledby="engine-h">
            <div className="pdp__top" data-seq style={d(60)}>
              <p className="pdp__maker">{e.manufacturer}</p>
              {kind && <span className="pill">{kind}</span>}
            </div>
            <h1 id="engine-h" className="pdp__code" data-seq style={d(120)}>
              {code}
            </h1>
            {series && (
              <p className="pdp__family" data-seq style={d(180)}>
                {tc("family", { family: series })}
                {detail && <span className="muted"> · {detail}</span>}
              </p>
            )}
            <dl className="spec" data-seq="fade" style={d(240)}>
              {rows.map((r) => (
                <div key={r.label}>
                  <dt>{r.label}</dt>
                  <dd>
                    {r.value}
                    {r.note && <small className="spec__note">{r.note}</small>}
                  </dd>
                </div>
              ))}
            </dl>
            {e.mileageKm.value == null && e.condition.value == null && e.testStatus.value == null && (
              <p className="disclosure" data-seq="fade" style={{ ...d(300), marginTop: 18 }}>
                <Info size={16} />
                <span>{t("unverified")}</span>
              </p>
            )}
            <p className="pdp__note" data-seq="fade" style={d(320)}>
              {order.ok ? t("noteOrder") : t("note")}
            </p>
            <div data-seq style={d(380)}>
              <EngineActions
                engine={{ id: e.id, label }}
                quoteHref={ask("quote")}
                fitHref={ask("fitment")}
                buy={order.ok ? <AddToCart engineId={e.id} inCart={order.inCart} /> : undefined}
              />
            </div>
            {stats.count > 0 && (
              <div className="pdp__reviews" data-seq="fade" style={d(440)}>
                <ReviewSummary count={stats.count} average={stats.average} link />
              </div>
            )}
          </section>
        </div>
      </div>
      {about && <EngineAbout refData={about} code={code} parts={e.listingKind.value !== "complete_engine"} />}
    </main>
  );
}

