import type { Metadata } from "next";
import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { site } from "@/config/site";
import { getFeatured } from "@/lib/inventory/repo";
import { cutoutFor } from "@/lib/cutouts";
import { displayCode, enginePath } from "@/lib/format";
import { JsonLd } from "@/components/json-ld";
import { Chevron } from "@/components/icons";
import { Finder } from "@/components/finder";
import { Strip } from "@/components/site-ui";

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

/** Codes people search for most; each opens the inventory filtered to it. */
const POPULAR = ["B58B30B", "139580", "S58B30A", "N63B44D"];

const d = (ms: number) => ({ ["--d" as string]: `${ms}ms` });

export default async function HomePage() {
  const t = await getTranslations("home");
  const [lead] = await getFeatured(1);
  const cover = lead?.photos[0];
  const cut = cover ? cutoutFor(cover.url) : null;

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
            <p className="eyebrow" data-seq style={d(100)}>
              {t("eyebrow")}
            </p>
            <h1 id="hero-h" className="display line-reveal" style={d(180)}>
              <span style={{ ["--l" as string]: 0 }}>{t("h1a")}</span>{" "}
              <span style={{ ["--l" as string]: 1 }}>{t("h1b")}</span>{" "}
              <em style={{ ["--l" as string]: 2 }}>{t("h1c")}</em>
            </h1>
            <p className="lead" data-seq style={{ ...d(300), maxWidth: "27em" }}>
              {t("lead")}
            </p>
            <div data-seq style={{ ...d(400), display: "grid", gap: 14 }}>
              <Finder id="hero-q" />
              <p className="code-chips">
                <span>{t("popular")}</span>
                {POPULAR.map((c) => (
                  <a key={c} href={`/engines?q=${encodeURIComponent(c)}`}>
                    {displayCode(c)}
                  </a>
                ))}
              </p>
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

      <Strip
        title={t("stripTitle")}
        entrance={600}
        items={[
          { glyph: "target", h: t("strip.photos.h"), p: t("strip.photos.p") },
          { glyph: "crate", h: t("strip.delivery.h"), p: t("strip.delivery.p") },
          { glyph: "diamond", h: t("strip.workshops.h"), p: t("strip.workshops.p") },
        ]}
      />
    </main>
  );
}
