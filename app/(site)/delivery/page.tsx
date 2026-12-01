import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { brandPhoto } from "@/lib/brand-photos";
import { Chevron } from "@/components/icons";
import { LeadForm } from "@/components/lead-forms";
import { PhotoHero } from "@/components/site-ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("delivery");
  return { title: t("metaTitle"), description: t("metaDescription"), alternates: { canonical: "/delivery" } };
}

const STEPS = ["confirmed", "preparation", "dispatch", "delivery"] as const;

export default async function DeliveryPage() {
  const t = await getTranslations("delivery");
  return (
    <main>
      <PhotoHero
        id="delivery-h"
        eyebrow={t("eyebrow")}
        title={t("h1")}
        lead={t("lead")}
        photo={brandPhoto("blocks-on-pallets")}
        caption={t("caption")}
        position="60% 35%"
      >
        <a className="btn btn--red arrow-nudge" href="#request">
          {t("cta")}
          <Chevron size={11} />
        </a>
      </PhotoHero>
      <section className="section" aria-labelledby="steps-h">
        <div className="wrap">
          <div className="light-panel">
            <h2 id="steps-h" className="h2">
              {t("stepsTitle")}
            </h2>
            {/* the line draws once, then each milestone follows; it describes the process, not a live shipment */}
            <ol className="steps" data-reveal>
              {STEPS.map((s, i) => (
                <li key={s} style={{ ["--i" as string]: i }}>
                  <h3>{t(`steps.${s}.h`)}</h3>
                  <p>{t(`steps.${s}.p`)}</p>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>
      <section className="section section--form" id="request" aria-labelledby="request-h">
        <div className="wrap split-form">
          <div className="split-form__intro" data-reveal>
            <p className="eyebrow">{t("requestEyebrow")}</p>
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
    </main>
  );
}
