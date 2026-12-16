import { localePath } from "@/i18n/config";
import { pageAlternates, shareBasics } from "@/lib/seo/alternates";
import { linker, pageLocale } from "@/i18n/server";
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { site } from "@/config/site";
import { engineBySlug, related as relatedTo } from "@/lib/inventory/public";
import { getPublicSettings } from "@/lib/settings";
import { summarise } from "@/lib/inventory/summary";
import { brandGroups, brandKey } from "@/lib/inventory/groups";
import { cutoutFor } from "@/lib/cutouts";
import { displayCode, enginePath, formatCc, formatEur, formatKm, formatNumber, kwToPs, splitFamily } from "@/lib/format";
import type { Shown, Verification } from "@/lib/inventory/types";
import { orderability } from "@/lib/orders/eligibility";
import { Gallery } from "@/components/gallery";
import { EngineActions } from "@/components/engine-actions";
import { ReviewSummary } from "@/components/reviews";
import { publicReviewStats } from "@/lib/reviews/service";
import { AddToCart } from "@/components/add-to-cart";
import { JsonLd, breadcrumbLd } from "@/components/json-ld";
import { productLd } from "@/lib/seo/structured";
import { Chevron, Info } from "@/components/icons";
import { Crumbs } from "@/components/site-ui";
import { EngineAbout } from "@/components/engine-reference";
import { EngineCard } from "@/components/engine-card";
import { ShortlistButtons } from "@/components/shortlist-buttons";
import { RecordView, ShortlistStrip } from "@/components/shortlist";
import { PrintButton } from "@/components/print-button";
import { engineReference } from "@/content/engines.en";
import { pricingNotes } from "@/lib/pricing-text";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const e = await engineBySlug(slug);
  if (!e) return { title: (await getTranslations("notFound"))("eyebrow"), robots: { index: false } };
  const tk = await getTranslations("kind");
  const t = await getTranslations("pdp");
  const kind = e.listingKind.value ? tk(e.listingKind.value) : tk("unknown");
  const code = displayCode(e.code);
  const title = `${e.manufacturer} ${code} · ${kind}`;
  const description = t("metaDescription", { maker: e.manufacturer, code, kind: kind.toLowerCase() });
  return {
    title,
    description,
    alternates: await pageAlternates(enginePath(e)),
    openGraph: {
      ...(await shareBasics()),
      title,
      description,
      url: localePath(await pageLocale(), enginePath(e)),
    },
    twitter: { card: "summary_large_image", title, description },
  };
}

const d = (ms: number) => ({ ["--d" as string]: `${ms}ms` });

export default async function EnginePage({ params }: Props) {
  const locale = await pageLocale();
  const lp = await linker();
  const { slug } = await params;
  const e = await engineBySlug(slug);
  if (!e) notFound();
  if (e.slug !== slug) permanentRedirect(lp(enginePath(e)));

  const t = await getTranslations("pdp");
  const tk = await getTranslations("kind");
  const tc = await getTranslations("catalog");
  const ts = await getTranslations("specs");
  const tp = await getTranslations("pricing");
  const { deliveryNote, disclaimer } = await pricingNotes(locale);
  const startingFrom = e.price == null && e.startingPriceCents != null ? formatEur(e.startingPriceCents / 100, locale) : null;
  const kind = e.listingKind.value ? tk(e.listingKind.value) : null;
  const code = displayCode(e.code);
  const title = `${e.manufacturer} ${code}`;
  const { series, detail } = splitFamily(e.family);
  const order = await orderability(e, await getPublicSettings());
  const brand = brandGroups([{ value: e.manufacturer, count: 1 }])[0];
  const about = engineReference(e.manufacturer, e.code);
  const stats = await publicReviewStats();
  const related = await relatedTo(e, 3);
  const tl = await getTranslations("shortlist");
  const stock = e.reservedUntil ? "reserved" : e.stockStatus;

  const productData = productLd(e, { base: site.url, path: lp(enginePath(e)), title, kind, currency: site.currency, seller: site.name, orderable: order.ok });

  const source = (s: Verification) => (s === "verified" ? null : t(`source.${s}`));
  const extra: { label: string; value: string; note: string | null; data?: boolean }[] = [];
  const add = <T,>(label: string, s: Shown<T>, fmt: (v: T) => string, data = false) => {
    if (s.value != null) extra.push({ label, value: fmt(s.value), note: source(s.status), data });
  };
  add(ts("fuelLabel"), e.fuel, (v) => ts(`fuel.${v}`));
  add(ts("displacement"), e.displacementCc, (v) => formatCc(v, locale), true);
  add(ts("power"), e.powerKw, (v) => `${formatNumber(v, locale)} kW · ${kwToPs(v)} PS`, true);
  add(ts("mileage"), e.mileageKm, (v) => formatKm(v, locale), true);
  add(ts("condition"), e.condition, (v) => ts(`conditions.${v}`));
  add(ts("tested"), e.testStatus, (v) => ts(`tests.${v}`));
  add(ts("grade"), e.grade, (v) => v);
  add(ts("included"), e.included, (v) => v.join(", "));

  const rows: { label: string; value: string; note?: string | null; data?: boolean }[] = [
    { label: t("manufacturer"), value: e.manufacturer },
    { label: t("engineCode"), value: code, note: source(e.codeStatus), data: true },
    ...(kind ? [{ label: t("productType"), value: kind }] : []),
    ...extra,
  ];
  // Availability and price lead the page in the offer panel; on the printed sheet they are rows like the rest.
  const printRows = [
    { label: t("availability"), value: t(`status.${stock}`) },
    {
      label: t("price"),
      value: e.price
        ? e.price.vatShown && e.price.vatIncluded
          ? t("priceVat", { price: formatEur(e.price.amountEur, locale) })
          : formatEur(e.price.amountEur, locale)
        : startingFrom
          ? `${tp("startingFrom")} ${startingFrom} · ${tp("subject")}`
          : t("priceOnRequest"),
    },
  ];
  const ask = (type: string) => `/contact?type=${type}&engine=${encodeURIComponent(e.id)}`;
  const label = `${e.manufacturer} ${code}`;

  return (
    <main className="engine-sheet">
      <JsonLd data={productData} />
      <JsonLd
        data={breadcrumbLd(site.url, [
          { name: t("engines"), path: lp("/engines") },
          { name: brand.label, path: lp(`/engines?brand=${brandKey(e.manufacturer)}`) },
          { name: code, path: lp(enginePath(e)) },
        ])}
      />
      <div className="wrap">
        <Crumbs
          label={t("breadcrumb")}
          items={[{ href: "/engines", label: t("engines") }, { href: `/engines?brand=${brandKey(e.manufacturer)}`, label: e.manufacturer }, { label: code }]}
        />

        <div className="pdp">
          <header className="pdp__identity seq">
            <div className="pdp__top" data-seq style={d(60)}>
              <p className="pdp__maker">{e.manufacturer}</p>
              {kind && <span className="pill">{kind}</span>}
            </div>
            <h1 id="engine-h" className="pdp__code data" data-seq style={d(120)}>
              {code}
            </h1>
            {series && (
              <p className="pdp__family" data-seq style={d(180)}>
                {tc("family", { family: series })}
                {detail && <span className="muted"> · {detail}</span>}
              </p>
            )}
          </header>

          <div className="pdp__media">
            <Gallery
              title={title}
              caption={t("photos")}
              photos={e.photos.map(({ url, alt, width, height, role }) => ({ url, alt, width, height, role, cut: cutoutFor(url) }))}
              sku={e.sku}
              rows={rows}
            />
          </div>

          <section className="pdp__info seq" aria-labelledby="engine-h">
            <div className="offer" data-seq="fade" style={d(200)}>
              <div className="offer__head">
                <p className="status status--lg" data-status={stock}>
                  {t(`status.${stock}`)}
                </p>
                <p className={`offer__price${startingFrom ? " offer__price--from" : ""}`}>
                  {e.price ? (
                    <>
                      <span className="data">{formatEur(e.price.amountEur, locale)}</span>
                      {e.price.vatShown && e.price.vatIncluded && <small>{t("inclVat")}</small>}
                    </>
                  ) : startingFrom ? (
                    <>
                      <span className="offer__from label">{tp("startingFrom")}</span>
                      <span className="data">{startingFrom}</span>
                      <small>{tp("finalNote")}</small>
                    </>
                  ) : (
                    <span className="offer__ask">{t("priceOnRequest")}</span>
                  )}
                </p>
              </div>
              <p className="pdp__note">{order.ok ? t("noteOrder") : t("note")}</p>
              {(startingFrom || !e.price) && <p className="pdp__note muted">{deliveryNote}</p>}
              <EngineActions
                engine={{ id: e.id, label }}
                summary={e.price ? formatEur(e.price.amountEur, locale) : startingFrom ? tp("from", { price: startingFrom }) : t(`status.${stock}`)}
                quoteHref={ask("quote")}
                fitHref={ask("fitment")}
                askHref={ask("condition")}
                buy={order.ok ? <AddToCart engineId={e.id} inCart={order.inCart} /> : undefined}
              />
              <ul className="assure">
                {site.baseCountry.published && (
                  <li>
                    <a href={lp("/delivery")}>{t("assure.delivery", { country: site.baseCountry.value })}</a>
                  </li>
                )}
                <li>
                  <a href={lp(ask("fitment"))}>{t("assure.fit")}</a>
                </li>
                <li>
                  <a href={lp("/standards")}>{t("assure.written")}</a>
                </li>
              </ul>
              <div className="offer__tools">
                <ShortlistButtons item={{ id: e.id, label }} labelled />
                <PrintButton label={t("print")} />
              </div>
              <p className="offer__disclaimer prose-sm muted">{disclaimer}</p>
            </div>

            <details className="unit-specs" open>
              <summary className="spec-head">
                <h2 className="label">{t("thisUnit")}</h2>
                <span className="label">
                  {t("sku")} <span className="data">{e.sku}</span>
                </span>
              </summary>
              <dl className="spec">
                {rows.map((r) => (
                  <div key={r.label}>
                    <dt>{r.label}</dt>
                    <dd className={r.data ? "data" : undefined}>
                      {r.value}
                      {r.note && <small className="spec__note">{r.note}</small>}
                    </dd>
                  </div>
                ))}
                {printRows.map((r) => (
                  <div key={r.label} className="print-only">
                    <dt>{r.label}</dt>
                    <dd>{r.value}</dd>
                  </div>
                ))}
              </dl>
              {e.mileageKm.value == null && e.condition.value == null && e.testStatus.value == null ? (
                <p className="disclosure" style={{ marginTop: 18 }}>
                  <Info size={16} />
                  <span>{t("unverified")}</span>
                </p>
              ) : (
                <p className="spec__legend">{t("legend")}</p>
              )}
            </details>
            {stats.count > 0 && (
              <div className="pdp__reviews" data-seq="fade" style={d(440)}>
                <ReviewSummary count={stats.count} average={stats.average} link />
              </div>
            )}
          </section>
        </div>
      </div>
      {about && <EngineAbout refData={about} code={code} parts={e.listingKind.value !== "complete_engine"} />}
      <div className="wrap">
        {related.length > 0 && (
          <section className="strip" aria-labelledby="related-h">
            <div className="strip__head">
              <h2 id="related-h" className="h2">
                {t("related")}
              </h2>
              <a className="link-red" href={lp(`/engines?brand=${brandKey(e.manufacturer)}`)}>
                {t("relatedAll", { maker: brand.label.split(" / ")[0] })}
                <Chevron size={11} />
              </a>
            </div>
            <ul className="cards">
              {related.map((r) => (
                <li key={r.id} data-reveal>
                  <EngineCard s={summarise(r)} />
                </li>
              ))}
            </ul>
          </section>
        )}
        <ShortlistStrip list="recent" title={tl("recentTitle")} skip={e.id} />
      </div>
      <RecordView item={{ id: e.id, label }} />
    </main>
  );
}
