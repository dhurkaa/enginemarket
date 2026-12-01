import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { brandPhoto } from "@/lib/brand-photos";
import { getSettings } from "@/lib/settings";
import { Chevron } from "@/components/icons";
import { PhotoHero, Strip } from "@/components/site-ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("about");
  return { title: t("metaTitle"), description: t("metaDescription"), alternates: { canonical: "/about" } };
}

export const dynamic = "force-dynamic";

/**
 * Credibility from facts only: the company block lists what the business has confirmed in /admin/settings
 * (legal name, registered address, register number, VAT ID) and stays out until then. No invented history,
 * staff numbers, certificates or testimonials.
 */
export default async function AboutPage() {
  const t = await getTranslations("about");
  const s = await getSettings();
  const c = s.company;
  const facts = [
    [t("facts.legalName"), c.legalName],
    [t("facts.address"), [c.street, [c.postcode, c.town].filter(Boolean).join(" "), c.country].filter(Boolean).join(", ")],
    [t("facts.register"), c.registerNumber],
    [t("facts.vatId"), c.vatId],
    [t("facts.director"), c.managingDirector],
    [t("facts.email"), s.contact.email],
    [t("facts.phone"), s.contact.phone],
  ].filter(([, v]) => v && v !== c.country);
  return (
    <main>
      <PhotoHero id="about-h" eyebrow={t("eyebrow")} title={t("h1")} lead={t("lead")} photo={brandPhoto("block-stacks")} caption={t("caption")}>
        <div className="btn-row">
          <a className="btn btn--red arrow-nudge" href="/engines">
            {t("primary")}
            <Chevron size={11} />
          </a>
          <a className="btn btn--outline" href="/contact">
            {t("secondary")}
          </a>
        </div>
      </PhotoHero>
      <Strip
        title={t("stripTitle")}
        items={[
          { glyph: "target", h: t("strip.search.h"), p: t("strip.search.p") },
          { glyph: "hatch", h: t("strip.photos.h"), p: t("strip.photos.p") },
          { glyph: "diamond", h: t("strip.sourcing.h"), p: t("strip.sourcing.p") },
          { glyph: "crate", h: t("strip.delivery.h"), p: t("strip.delivery.p") },
        ]}
      />
      {facts.length > 0 && (
        <section className="section" aria-labelledby="company-h" style={{ paddingTop: 48 }}>
          <div className="wrap split-form">
            <div className="split-form__intro" data-reveal>
              <h2 id="company-h" className="h2">
                {t("companyTitle")}
              </h2>
              <p className="muted">{t("companyLine")}</p>
            </div>
            <dl className="bank company-facts" data-reveal>
              {facts.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      )}
    </main>
  );
}
