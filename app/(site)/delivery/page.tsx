import { pageAlternates } from "@/lib/seo/alternates";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { site } from "@/config/site";
import { NextLinks, Steps } from "@/components/site-sections";
import { brandPhoto } from "@/lib/brand-photos";
import { Chevron } from "@/components/icons";
import { LeadForm } from "@/components/lead-forms";
import { PhotoHero } from "@/components/site-ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("delivery");
  return { title: t("metaTitle"), description: t("metaDescription"), alternates: await pageAlternates("/delivery") };
}

export default async function DeliveryPage() {
  const t = await getTranslations("delivery");
  const tc = await getTranslations("common");
  const link = (key: "sourcing" | "trade" | "delivery" | "standards" | "inventory", href: string) => ({
    href,
    title: tc(`links.${key}.title`),
    text: tc(`links.${key}.text`),
    cta: tc(`links.${key}.cta`),
  });
  const locale = await getLocale();
  const names = new Intl.DisplayNames([locale], { type: "region" });
  const countries = site.countries.map((c) => ({ code: c, name: names.of(c) ?? c })).sort((a, b) => a.name.localeCompare(b.name, locale));
  return (
    <main>
      <PhotoHero id="delivery-h" title={t("h1")} lead={t("lead")} photo={brandPhoto("blocks-on-pallets")} caption={t("caption")} position="60% 35%">
        <a className="btn btn--red arrow-nudge" href="#request">
          {t("cta")}
          <Chevron size={11} />
        </a>
      </PhotoHero>
      <Steps id="how-h" title={t("howTitle")} steps={(["1", "2", "3", "4"] as const).map((k) => ({ title: t(`steps.${k}.title`), text: t(`steps.${k}.text`) }))} band={false} />
      <section className="band countries" aria-labelledby="countries-h">
        <div className="wrap countries__grid">
          <div data-reveal>
            <h2 id="countries-h" className="display display--sm">
              {t("countriesTitle")}
            </h2>
            <p className="lead">
              {site.baseCountry.published ? `${t("countriesFrom", { country: site.baseCountry.value })} ` : ""}
              {t("countriesNote")}
            </p>
          </div>
          <ul className="countries__list" data-reveal>
            {countries.map((c) => (
              <li key={c.code}>
                <span className="data">{c.code}</span>
                {c.name}
              </li>
            ))}
          </ul>
        </div>
      </section>
      <section className="section section--form" id="request" aria-labelledby="request-h">
        <div className="wrap split-form">
          <div className="split-form__intro" data-reveal>
            <h2 id="request-h" className="h2">
              {t("requestTitle")}
            </h2>
            <p className="muted">{t("requestLine")}</p>
          </div>
          <div className="form-card" data-reveal>
            <LeadForm kind="delivery" idPrefix="dl" />
          </div>
        </div>
      </section>
      <NextLinks id="next-h" title={tc("next")} items={[link("inventory", "/engines"), link("sourcing", "/sourcing"), link("standards", "/standards")]} />
    </main>
  );
}
