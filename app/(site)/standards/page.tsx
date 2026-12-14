import { pageAlternates } from "@/lib/seo/alternates";
import { linker } from "@/i18n/server";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { FactGrid } from "@/components/site-sections";
import { site } from "@/config/site";
import { brandPhoto } from "@/lib/brand-photos";
import { Info } from "@/components/icons";
import { PhotoHero } from "@/components/site-ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("standards");
  return { title: t("metaTitle"), description: t("metaDescription"), alternates: await pageAlternates("/standards") };
}

const GRADES = ["A", "B", "C"] as const;
const ASK = ["checks", "documents", "included", "warranty"] as const;

export default async function StandardsPage() {
  const lp = await linker();
  const t = await getTranslations("standards");
  return (
    <main className="service">
      <PhotoHero id="standards-h" title={t("h1")} lead={t("lead")} photo={brandPhoto("pistons")} caption={t("caption")} tone="mono">
        <a className="btn btn--outline" href={lp("/contact?type=condition")}>
          {t("cta")}
        </a>
      </PhotoHero>
      <FactGrid
        id="marks-h"
        title={t("marksTitle")}
        intro={t("marksIntro")}
        items={(["verified", "supplier", "reference"] as const).map((k) => ({ title: t(`marks.${k}.title`), text: t(`marks.${k}.text`) }))}
      />
      <section className="section" aria-labelledby="grades-h">
        <div className="wrap" style={{ display: "grid", gap: 20 }}>
          <h2 id="grades-h" className="sr-only">
            {t("gradesTitle")}
          </h2>
          <ul className="grades">
            {GRADES.map((g, i) => (
              <li key={g} className="grade" data-reveal style={{ ["--i" as string]: i }}>
                <h3>
                  <span className="grade__letter" aria-hidden="true">
                    {g}
                  </span>
                  <span>
                    <span className="sr-only">Grade {g}: </span>
                    {t(`grades.${g}.name`)}
                  </span>
                </h3>
                <p>{t(`grades.${g}.text`)}</p>
              </li>
            ))}
          </ul>
          {!site.features.gradesConfirmed && (
            <p className="disclosure" data-reveal>
              <Info size={16} />
              <span>{t("disclosure")}</span>
            </p>
          )}
        </div>
      </section>
      <section className="section" aria-labelledby="ask-h" style={{ paddingTop: 8 }}>
        <div className="wrap split-form">
          <div className="split-form__intro" data-reveal>
            <h2 id="ask-h" className="h2">
              {t("askTitle")}
            </h2>
            <p className="muted">{t("askLine")}</p>
          </div>
          <div className="accordion" data-reveal>
            {ASK.map((k) => (
              <details key={k}>
                <summary>{t(`ask.${k}.q`)}</summary>
                <div>{t(`ask.${k}.a`)}</div>
              </details>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
