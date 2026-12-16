import { localePath } from "@/i18n/config";
import { pageAlternates, shareBasics } from "@/lib/seo/alternates";
import { linker, pageLocale } from "@/i18n/server";
import type { Metadata } from "next";
import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { site } from "@/config/site";
import { catalogue, featured } from "@/lib/inventory/public";
import { carTree } from "@/lib/inventory/car-tree";
import type { Verification } from "@/lib/inventory/types";
import { cutoutFor } from "@/lib/cutouts";
import { countryName } from "@/lib/documents/model";
import { brandPhoto } from "@/lib/brand-photos";
import { displayCode, enginePath, formatCc, formatEur, formatKm, splitFamily } from "@/lib/format";
import { EngineProfiles } from "@/components/engine-profiles";
import { JsonLd } from "@/components/json-ld";
import { Arrow, Check, Chevron } from "@/components/icons";
import { Finder } from "@/components/finder";
import { CarFinder } from "@/components/car-finder";
import { HeroViews } from "@/components/hero-views";
import { ReviewCard, ReviewSummary } from "@/components/reviews";
import { publicReviews, publicReviewStats } from "@/lib/reviews/service";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("meta");
  return {
    title: { absolute: t("homeTitle") },
    description: t("homeDescription"),
    alternates: await pageAlternates("/"),
    openGraph: { ...(await shareBasics()), title: t("homeTitle"), description: t("homeDescription"), url: localePath(await pageLocale(), "/") },
  };
}

const POPULAR = ["B58B30B", "139580", "S58B30A", "N63B44D"];

const ASK = ["checks", "documents", "included", "warranty"] as const;
// How an order goes, and what is confirmed in writing before anything leaves the warehouse.
const FLOW = ["find", "vin", "written", "pay"] as const;
const CONFIRMED = ["fit", "included", "checks", "cover", "delivery"] as const;

const d = (ms: number) => ({ ["--d" as string]: `${ms}ms` });

export default async function HomePage() {
  const locale = await pageLocale();
  const lp = await linker();
  const t = await getTranslations("home");
  const tr = await getTranslations("reviews");
  const tk = await getTranslations("kind");
  const tp = await getTranslations("pdp");
  const tpr = await getTranslations("pricing");
  const ts = await getTranslations("specs");
  const tst = await getTranslations("standards");
  const [[lead], stock, reviews, stats, makes] = await Promise.all([featured(1), catalogue({ sort: "code" }), publicReviews(3), publicReviewStats(), carTree()]);
  // Use only photos currently published on the listing. Prefer the wide three-quarter view of the B58.
  const views = (lead?.photos ?? []).flatMap((photo) => {
    const cut = cutoutFor(photo.url);
    return cut ? [{ src: cut.url, alt: photo.alt }] : [];
  });
  const opener = views.findIndex((v) => v.src === "/cutouts/em-0001/03.webp");
  if (opener > 0) views.unshift(...views.splice(opener, 1));
  if (!views.length && lead?.photos[0]) views.push({ src: lead.photos[0].url, alt: lead.photos[0].alt });
  const leadFamily = lead ? splitFamily(lead.family) : null;

  // The featured listing's own values with their real sources: the proof is the page itself.
  const sourceLabel = (s: Verification) => (s === "verified" ? t("proof.verified") : tp(`source.${s}`));
  const proof: { label: string; value: string; status: Verification; data?: boolean }[] = [];
  if (lead) {
    proof.push({ label: tp("engineCode"), value: displayCode(lead.code), status: lead.codeStatus, data: true });
    if (lead.listingKind.value) proof.push({ label: tp("productType"), value: tk(lead.listingKind.value), status: lead.listingKind.status });
    if (lead.displacementCc.value != null)
      proof.push({ label: ts("displacement"), value: formatCc(lead.displacementCc.value, locale), status: lead.displacementCc.status, data: true });
    if (lead.fuel.value) proof.push({ label: ts("fuelLabel"), value: ts(`fuel.${lead.fuel.value}`), status: lead.fuel.status });
    if (lead.mileageKm.value != null) proof.push({ label: ts("mileage"), value: formatKm(lead.mileageKm.value, locale), status: lead.mileageKm.status, data: true });
    if (lead.condition.value) proof.push({ label: ts("condition"), value: ts(`conditions.${lead.condition.value}`), status: lead.condition.status });
  }
  const pallets = brandPhoto("blocks-on-pallets");
  const baseCountry = countryName(site.defaultCountry, locale);
  const services = [
    { key: "sourcing", href: "/sourcing" },
    { key: "trade", href: "/workshops" },
    { key: "delivery", href: "/delivery" },
  ] as const;

  return (
    <main>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: site.name,
          url: site.url,
          potentialAction: { "@type": "SearchAction", target: `${site.url}/engines?q={code}`, "query-input": "required name=code" },
        }}
      />

      <section className="home-hero" aria-labelledby="hero-h">
        <div className="wrap home-hero__grid">
          <div className="home-hero__copy seq">
            {site.baseCountry.published && (
              <p className="origin" data-seq="fade">
                {t("location", { country: baseCountry })}
              </p>
            )}
            <h1 id="hero-h" className="display hero-lines">
              <span>
                <span>{t("h1a")}</span>
              </span>{" "}
              <span className="hero-pair">
                <span>{t("h1b")}</span> <span>{t("h1c")}</span>
              </span>
            </h1>
            <p className="lead" data-seq style={d(175)}>
              {t("lead")}
            </p>
            <div className="btn-row" data-seq style={d(240)}>
              <a className="btn btn--red" href={lp("/engines")}>
                {t("primary")}
                <Arrow size={20} />
              </a>
              <a className="source-link u-line" href={lp("/sourcing")}>
                {t("secondary")}
                <Arrow size={18} />
              </a>
            </div>
          </div>
          {lead && views.length > 0 && (
            <HeroViews
              views={views}
              href={lp(enginePath(lead))}
              label={t("featured")}
              name={lead.manufacturer + " " + displayCode(lead.code)}
              detail={leadFamily?.detail ?? ""}
              price={
                lead.price
                  ? formatEur(lead.price.amountEur, locale)
                  : lead.startingPriceCents != null
                    ? tpr("from", { price: formatEur(lead.startingPriceCents / 100, locale) })
                    : null
              }
            />
          )}
          <div className="hero-search">
            <Finder id="hero-q" variant="dark" />
            <p className="code-chips">
              <span>{t("popular")}</span>
              {POPULAR.map((code) => (
                <a key={code} className="data" href={lp("/engines?q=" + encodeURIComponent(code))}>
                  {displayCode(code)}
                </a>
              ))}
            </p>
          </div>
        </div>
      </section>

      {makes.length > 0 && (
        <section id="home-finder" className="band home-finder" aria-labelledby="finder-h">
          <div className="wrap home-finder__grid">
            <div className="home-finder__copy" data-reveal>
              <h2 id="finder-h" className="display display--sm">
                {t("finder.title")}
              </h2>
              <p className="lead">{t("finder.body")}</p>
              <p className="home-finder__small">{t("finder.confirm")}</p>
            </div>
            <div data-reveal>
              <CarFinder makes={makes} stock={stock.items} />
            </div>
          </div>
        </section>
      )}

      {stock.items.length > 0 && (
        <section className="section code-index" aria-labelledby="index-h">
          <div className="wrap">
            <div className="code-index__head">
              <h2 id="index-h" className="h2">
                {t("index.title")}
              </h2>
              <a className="link-red" href={lp("/engines")}>
                {stock.total > stock.items.length ? t("index.all", { count: stock.total }) : t("index.filter")}
                <Chevron size={11} />
              </a>
            </div>
            <ul className="code-index__list">
              {stock.items.map((e) => {
                const { series } = splitFamily(e.family);
                return (
                  <li key={e.id}>
                    <a href={lp(enginePath(e))}>
                      <span className="code-index__code data">{displayCode(e.code)}</span>{" "}
                      <span className="code-index__meta">
                        {e.manufacturer}
                        {series ? ` · ${t("index.family", { family: series })}` : ""}
                      </span>{" "}
                      {e.listingKind.value && <span className="code-index__kind">{tk(e.listingKind.value)}</span>}
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>
      )}

      <EngineProfiles items={stock.items} />

      <section className="band order-flow" aria-labelledby="flow-h">
        <div className="wrap">
          <div className="order-flow__head" data-reveal>
            <h2 id="flow-h" className="display display--sm">
              {t("order.title")}
            </h2>
            <p className="lead">{t("order.lead")}</p>
          </div>
          <ol className="order-flow__steps">
            {FLOW.map((k, i) => (
              <li key={k} data-reveal style={{ ["--i" as string]: i }}>
                <span className="order-flow__n data" aria-hidden="true">
                  {i + 1}
                </span>
                <h3>{t(`order.steps.${k}.title`)}</h3>
                <p>{k === "pay" ? t("order.steps.pay.text", { country: baseCountry }) : t(`order.steps.${k}.text`)}</p>
              </li>
            ))}
          </ol>
          <div className="order-flow__checks" data-reveal>
            <h3 className="h3">{t("order.checks.title")}</h3>
            <ul>
              {CONFIRMED.map((k) => (
                <li key={k}>
                  <Check size={14} />
                  <span>{t(`order.checks.${k}`)}</span>
                </li>
              ))}
            </ul>
            <p className="order-flow__links">
              <a className="link-red" href={lp("/delivery")}>
                {t("order.linkDelivery")}
                <Chevron size={11} />
              </a>
              <a className="link-red" href={lp("/standards")}>
                {t("faq.more")}
                <Chevron size={11} />
              </a>
            </p>
          </div>
        </div>
      </section>

      {lead && proof.length > 0 && (
        <section className="proof" aria-labelledby="proof-h">
          <div className="wrap proof__grid">
            <div className="proof__copy" data-reveal>
              <h2 id="proof-h" className="display display--sm">
                {t("proof.title")}
              </h2>
              <p className="lead">{t("proof.body")}</p>
              <a className="link-red" href={lp("/standards")}>
                {t("proof.cta")}
                <Chevron size={11} />
              </a>
            </div>
            <div className="plate" data-reveal>
              <div className="plate__head">
                <p className="label">{t("proof.example", { label: `${lead.manufacturer} ${displayCode(lead.code)}` })}</p>
                <p className="label">
                  {tp("sku")} <span className="data">{lead.sku}</span>
                </p>
              </div>
              <dl className="plate__rows">
                {proof.map((r) => (
                  <div key={r.label}>
                    <dt>{r.label}</dt>
                    <dd className={r.data ? "data" : undefined}>{r.value}</dd>
                    <dd className="plate__source" data-source={r.status}>
                      {sourceLabel(r.status)}
                    </dd>
                  </div>
                ))}
              </dl>
              <a className="plate__link" href={lp(enginePath(lead))}>
                {t("proof.open")}
                <Chevron size={11} />
              </a>
            </div>
          </div>
        </section>
      )}

      <section className="services" aria-labelledby="services-h">
        <div className="wrap services__grid">
          <figure className="services__photo" data-reveal="curtain">
            <Image src={pallets.url} alt={pallets.alt} fill sizes="(max-width: 900px) 100vw, 44vw" />
            <figcaption>{t("services.caption")}</figcaption>
          </figure>
          <div>
            <h2 id="services-h" className="display display--sm" data-reveal>
              {t("services.title")}
            </h2>
            <ol className="services__list">
              {services.map((s, i) => (
                <li key={s.key}>
                  <a href={lp(s.href)}>
                    <span className="services__n data" aria-hidden="true">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <span className="services__title">{t(`services.${s.key}.title`)}</span>
                    <span className="services__line">{t(`services.${s.key}.line`)}</span>
                    <span className="link-red">
                      {t(`services.${s.key}.cta`)}
                      <Chevron size={11} />
                    </span>
                  </a>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <section className="band home-faq" aria-labelledby="faq-h">
        <div className="wrap home-faq__grid">
          <div data-reveal>
            <h2 id="faq-h" className="display display--sm">
              {tst("askTitle")}
            </h2>
            <p className="lead">{tst("askLine")}</p>
            <a className="link-red" href={lp("/standards")}>
              {t("faq.more")}
              <Chevron size={11} />
            </a>
          </div>
          <div className="accordion" data-reveal>
            {ASK.map((k) => (
              <details key={k}>
                <summary>{tst(`ask.${k}.q`)}</summary>
                <div>{tst(`ask.${k}.a`)}</div>
              </details>
            ))}
          </div>
        </div>
      </section>

      {stats.count > 0 && (
        <section className="section home-reviews" aria-labelledby="home-reviews-h">
          <div className="wrap">
            <div className="home-reviews__head" data-reveal>
              <h2 id="home-reviews-h" className="h2">
                {tr("homeTitle")}
              </h2>
              <ReviewSummary count={stats.count} average={stats.average} />
            </div>
            <ul className="review-grid">
              {reviews.map((r, i) => (
                <li key={r.id} data-reveal style={{ ["--i" as string]: i }}>
                  <ReviewCard r={r} />
                </li>
              ))}
            </ul>
            <p data-reveal>
              <a className="btn btn--outline arrow-nudge" href={lp("/reviews")}>
                {tr("homeAll")}
                <Chevron size={11} />
              </a>
            </p>
          </div>
        </section>
      )}

      <section className="closing" aria-labelledby="closing-h">
        <div className="wrap closing__grid">
          <div data-reveal>
            <h2 id="closing-h" className="display display--sm">
              {t("closing.title")}
            </h2>
            <p>{t("closing.line")}</p>
          </div>
          <div className="btn-row closing__actions" data-reveal>
            <a className="btn btn--red arrow-nudge" href={lp("/engines#search")}>
              {t("closing.search")}
              <Chevron size={11} />
            </a>
            <a className="btn btn--ink arrow-nudge" href={lp("/sourcing")}>
              {t("closing.source")}
              <Chevron size={11} />
            </a>
          </div>
        </div>
      </section>
    </main>
  );
}
