import { pageLocale } from "@/i18n/server";
import { getTranslations } from "next-intl/server";
import type { EngineReference } from "@/content/engines.en";

export async function EngineAbout({ refData, code, parts }: { refData: EngineReference & { variant: string | null }; code: string; parts: boolean }) {
  const t = await getTranslations("pdp.reference");
  const tc = await getTranslations("common");
  const locale = await pageLocale();
  return (
    <section className="section about-engine" aria-labelledby="about-engine-h">
      <div className="wrap">
        <header className="about-engine__head" data-reveal>
          <h2 id="about-engine-h" className="h2">
            {t("title", { name: refData.name })}
          </h2>
          <p className="muted about-engine__basis">{t("basis")}</p>
          {locale !== "en" && (
            <p className="muted about-engine__basis" data-testid="english-only">
              {tc("englishOnlyReference")}
            </p>
          )}
        </header>

        <div className="about-engine__grid" lang={locale !== "en" ? "en" : undefined}>
          <div className="about-engine__col" data-reveal>
            <div className="about-engine__prose">
              {refData.summary.map((p) => (
                <p key={p.slice(0, 32)}>{p}</p>
              ))}
            </div>
            {refData.variant && (
              <div className="about-engine__variant">
                <h3 className="h3">{t("variant", { code })}</h3>
                <p>{refData.variant}</p>
              </div>
            )}
            <details className="reference-data" open>
              <summary>
                <h3 className="h3">{t("facts")}</h3>
              </summary>
              <dl className="spec spec--tight">
                {refData.facts.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd className="tnum">{value}</dd>
                  </div>
                ))}
              </dl>
            </details>
          </div>

          <div className="about-engine__col" data-reveal style={{ ["--i" as string]: 1 }}>
            <details className="reference-data" open>
              <summary>
                <h3 className="h3">{t("outputs")}</h3>
              </summary>
              <dl className="spec spec--tight">
                {refData.outputs.map(([version, rating]) => (
                  <div key={version}>
                    <dt>{version}</dt>
                    <dd className="tnum">{rating}</dd>
                  </div>
                ))}
              </dl>
              <p className="about-engine__small muted">{t("outputsNote")}</p>
            </details>

            <h3 className="h3 about-engine__sub">{t("applications")}</h3>
            <ul className="about-engine__list">
              {refData.applications.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
            <p className="about-engine__small muted">{t("applicationsNote")}</p>

            <details className="reference-data" open>
              <summary>
                <h3 className="h3">{t("notes")}</h3>
              </summary>
              <ul className="about-engine__list">
                {parts && <li>{t("partsNote", { name: refData.name })}</li>}
                {refData.notes.map((n) => (
                  <li key={n.slice(0, 32)}>{n}</li>
                ))}
              </ul>
            </details>
            <details className="about-engine__sources">
              <summary>{t("sources", { count: refData.sources.length })}</summary>
              <ul>
                {refData.sources.map((s) => (
                  <li key={s.url}>
                    <a href={s.url} rel="noopener noreferrer nofollow" target="_blank">
                      {s.label}
                      <span className="sr-only"> {t("newTab")}</span>
                    </a>
                  </li>
                ))}
              </ul>
              <p className="muted">{t("researched")}</p>
            </details>
          </div>
        </div>
      </div>
    </section>
  );
}
