import { pageAlternates } from "@/lib/seo/alternates";
import { linker } from "@/i18n/server";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NextLinks, Steps } from "@/components/site-sections";
import { brandPhoto } from "@/lib/brand-photos";
import { Arrow, Chevron } from "@/components/icons";
import { LeadForm } from "@/components/lead-forms";
import { PhotoHero } from "@/components/site-ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("workshops");
  return { title: t("metaTitle"), description: t("metaDescription"), alternates: await pageAlternates("/workshops") };
}

export default async function WorkshopsPage() {
  const lp = await linker();
  const t = await getTranslations("workshops");
  const tc = await getTranslations("common");
  const link = (key: "sourcing" | "trade" | "delivery" | "standards" | "inventory", href: string) => ({
    href,
    title: tc(`links.${key}.title`),
    text: tc(`links.${key}.text`),
    cta: tc(`links.${key}.cta`),
  });
  return (
    <main className="service">
      <PhotoHero id="workshops-h" title={t("h1")} lead={t("lead")} photo={brandPhoto("i3-rex-workshop")} caption={t("caption")} position="70% 40%">
        <div className="btn-row">
          <a className="btn btn--red arrow-nudge" href="#apply">
            {t("primary")}
            <Chevron size={11} />
          </a>
          <a className="btn btn--outline" href={lp("/engines")}>
            {t("secondary")}
          </a>
        </div>
      </PhotoHero>
      <section className="trade-tools" aria-labelledby="tools-h">
        <div className="wrap steps__grid">
          <div className="steps__intro">
            <h2 className="display display--sm" id="tools-h">
              {t("toolsTitle")}
            </h2>
            <p className="lead">{t("toolsIntro")}</p>
          </div>
          <ul>
            {(
              [
                ["search", "/engines#search"],
                ["list", "/engines?view=list"],
                ["saved", "/saved"],
                ["sheet", "/engines"],
              ] as const
            ).map(([key, href]) => (
              <li key={key}>
                <a href={lp(href)}>
                  <h3>{t(`tools.${key}.title`)}</h3>
                  <p>{t(`tools.${key}.text`)}</p>
                  <Arrow size={23} />
                </a>
              </li>
            ))}
          </ul>
        </div>
      </section>
      <Steps id="how-h" title={t("howTitle")} steps={(["1", "2", "3"] as const).map((k) => ({ title: t(`steps.${k}.title`), text: t(`steps.${k}.text`) }))} />
      <section className="service-request light-panel" id="apply" aria-labelledby="apply-h">
        <div className="wrap split-form">
          <div className="split-form__intro" data-reveal>
            <h2 id="apply-h" className="h2">
              {t("applyTitle")}
            </h2>
            <p className="muted">{t("applyLine")}</p>
          </div>
          <div className="form-card">
            <LeadForm kind="trade" idPrefix="tr" />
          </div>
        </div>
      </section>
      <NextLinks id="next-h" title={tc("next")} items={[link("inventory", "/engines"), link("sourcing", "/sourcing"), link("delivery", "/delivery")]} />
    </main>
  );
}
