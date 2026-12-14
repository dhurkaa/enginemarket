import { pageAlternates } from "@/lib/seo/alternates";
import { linker } from "@/i18n/server";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { FactGrid, NextLinks } from "@/components/site-sections";
import { brandPhoto } from "@/lib/brand-photos";
import { getPublicSettings } from "@/lib/settings";
import { Chevron } from "@/components/icons";
import { PhotoHero } from "@/components/site-ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("about");
  return { title: t("metaTitle"), description: t("metaDescription"), alternates: await pageAlternates("/about") };
}

export default async function AboutPage() {
  const lp = await linker();
  const t = await getTranslations("about");
  const tc = await getTranslations("common");
  const link = (key: "sourcing" | "trade" | "delivery" | "standards" | "inventory", href: string) => ({
    href,
    title: tc(`links.${key}.title`),
    text: tc(`links.${key}.text`),
    cta: tc(`links.${key}.cta`),
  });
  const s = await getPublicSettings();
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
    <main className="service">
      <PhotoHero id="about-h" title={t("h1")} lead={t("lead")} photo={brandPhoto("block-stacks")} caption={t("caption")}>
        <div className="btn-row">
          <a className="btn btn--red arrow-nudge" href={lp("/engines")}>
            {t("primary")}
            <Chevron size={11} />
          </a>
          <a className="btn btn--outline" href={lp("/contact")}>
            {t("secondary")}
          </a>
        </div>
      </PhotoHero>
      <FactGrid id="ways-h" title={t("waysTitle")} items={(["photos", "sources", "written"] as const).map((k) => ({ title: t(`ways.${k}.title`), text: t(`ways.${k}.text`) }))} />
      {facts.length > 0 && (
        <section className="section" aria-labelledby="company-h" style={{ paddingTop: 48 }}>
          <div className="wrap split-form">
            <div className="split-form__intro" data-reveal>
              <h2 id="company-h" className="h2">
                {t("companyTitle")}
              </h2>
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
      <NextLinks id="next-h" title={tc("next")} items={[link("inventory", "/engines"), link("sourcing", "/sourcing"), link("standards", "/standards")]} />
    </main>
  );
}
