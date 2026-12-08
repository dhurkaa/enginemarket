import type { Metadata } from "next";
import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { site } from "@/config/site";
import { getFeatured, getPublicEngineById, queryPublicStock } from "@/lib/inventory/repo";
import { cutoutFor } from "@/lib/cutouts";
import { displayCode, enginePath, splitFamily } from "@/lib/format";
import { HERO_FILM, STUDIO_RENDERS } from "@/lib/renders";
import { JsonLd } from "@/components/json-ld";
import { Chevron } from "@/components/icons";
import { Finder } from "@/components/finder";
import { HeroFilm } from "@/components/hero-film";
import { ReviewCard, ReviewSummary } from "@/components/reviews";
import { publishedReviews, reviewStats } from "@/lib/reviews/service";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("meta");
  return {
    title: { absolute: t("homeTitle") },
    description: t("homeDescription"),
    alternates: { canonical: "/" },
    openGraph: { title: t("homeTitle"), description: t("homeDescription"), url: "/" },
  };
}

const POPULAR = ["B58B30B", "139580", "S58B30A", "N63B44D"];
const BY_CAR = ["M340i", "X5", "C 43"];

const d = (ms: number) => ({ ["--d" as string]: `${ms}ms` });

export default async function HomePage() {
  const t = await getTranslations("home");
  const tr = await getTranslations("reviews");
  const tk = await getTranslations("kind");
  const [[lead], stock, reviews, stats, studioEngines] = await Promise.all([
    getFeatured(1),
    queryPublicStock({ sort: "code" }),
    publishedReviews(3),
    reviewStats(),
    Promise.all(STUDIO_RENDERS.map((r) => getPublicEngineById(r.engineId))),
  ]);
  const cover = lead?.photos[0];
  const cut = cover ? cutoutFor(cover.url) : null;
  const studio = STUDIO_RENDERS.flatMap((r, i) => {
    const e = studioEngines[i];
    return e ? [{ ...r, e }] : [];
  });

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
            <h1 id="hero-h" className="display line-reveal" style={d(120)}>
              <span style={{ ["--l" as string]: 0 }}>{t("h1a")}</span>{" "}
              <span style={{ ["--l" as string]: 1 }}>{t("h1b")}</span>{" "}
              <span style={{ ["--l" as string]: 2 }}>{t("h1c")}</span>
            </h1>
            <p className="lead" data-seq style={{ ...d(300), maxWidth: "27em" }}>
              {t("lead")}
            </p>
            <div data-seq style={{ ...d(400), display: "grid", gap: 14 }}>
              <Finder id="hero-q" />
              <div style={{ display: "grid", gap: 8 }}>
                <p className="code-chips">
                  <span>{t("popular")}</span>
                  {POPULAR.map((c) => (
                    <a key={c} href={`/engines?q=${encodeURIComponent(c)}`}>
                      {displayCode(c)}
                    </a>
                  ))}
                </p>
                <p className="code-chips">
                  <span>{t("byCar")}</span>
                  {BY_CAR.map((c) => (
                    <a key={c} href={`/engines?q=${encodeURIComponent(c)}`}>
                      {c}
                    </a>
                  ))}
                </p>
              </div>
            </div>
            <div className="btn-row" data-seq style={{ ...d(500), marginTop: 4 }}>
              <a className="btn btn--red arrow-nudge" href="/engines">
                {t("primary")}
                <Chevron size={11} />
              </a>
              <a className="btn btn--outline arrow-nudge" href="/sourcing">
                {t("secondary")}
                <Chevron size={11} />
              </a>
            </div>
          </div>

          <div className="home-hero__stage">
            {cover && (
              <Image
                className="settle"
                src={cut?.url ?? cover.url}
                alt={cover.alt}
                fill
                preload
                sizes="(max-width: 960px) 100vw, 60vw"
                style={{ objectFit: "contain", objectPosition: "60% 50%", padding: "7% 0 9%" }}
              />
            )}
            {lead?.id === HERO_FILM.engineId && <HeroFilm webm={HERO_FILM.webm} mp4={HERO_FILM.mp4} />}
          </div>
        </div>
        {lead && (
          <a className="featured-tag seq" href={enginePath(lead)}>
            <span className="featured-tag__slash" aria-hidden="true" />
            <small data-seq="fade" style={d(650)}>
              {t("featured")}
            </small>
            <strong data-seq="fade" style={d(700)}>
              {lead.manufacturer} {displayCode(lead.code)}
            </strong>
          </a>
        )}
      </section>

      {studio.length > 0 && (
        <section className="studio" aria-labelledby="studio-h">
          <div className="wrap">
            <div className="studio__head">
              <h2 id="studio-h" className="h2">
                {t("studio.title")}
              </h2>
              <p className="studio__note">{t("studio.note")}</p>
            </div>
            <ul className="studio__grid">
              {studio.map(({ e, src, spec }, i) => (
                <li key={e.id} className="studio__item">
                  <a href={enginePath(e)}>
                    <span className="studio__media">
                      <Image src={src} alt="" fill sizes={i === 0 ? "(max-width: 1360px) 100vw, 1296px" : "(max-width: 700px) 100vw, 648px"} />
                    </span>
                    <span className="studio__text">
                      <span className="studio__code">{displayCode(e.code)}</span>{" "}
                      <span className="studio__spec">
                        {e.manufacturer} · {spec}
                      </span>{" "}
                      <span className="link-red">
                        {t("studio.view")}
                        <Chevron size={11} />
                      </span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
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
              <a className="link-red" href="/engines">
                {stock.total > stock.items.length ? t("index.all", { count: stock.total }) : t("index.filter")}
                <Chevron size={11} />
              </a>
            </div>
            <ul className="code-index__list">
              {stock.items.map((e) => {
                const { series } = splitFamily(e.family);
                return (
                  <li key={e.id}>
                    <a href={enginePath(e)}>
                      <span className="code-index__code">{displayCode(e.code)}</span>{" "}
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
              <a className="btn btn--outline arrow-nudge" href="/reviews">
                {tr("homeAll")}
                <Chevron size={11} />
              </a>
            </p>
          </div>
        </section>
      )}
    </main>
  );
}
