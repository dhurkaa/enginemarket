import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { brandPhoto } from "@/lib/brand-photos";
import { Chevron } from "@/components/icons";
import { LeadForm } from "@/components/lead-forms";
import { PhotoHero, Strip } from "@/components/site-ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("workshops");
  return { title: t("metaTitle"), description: t("metaDescription"), alternates: { canonical: "/workshops" } };
}

export default async function WorkshopsPage() {
  const t = await getTranslations("workshops");
  return (
    <main>
      <PhotoHero
        id="workshops-h"
        eyebrow={t("eyebrow")}
        title={t("h1")}
        lead={t("lead")}
        photo={brandPhoto("i3-rex-workshop")}
        caption={t("caption")}
        position="70% 40%"
      >
        <div className="btn-row">
          <a className="btn btn--red arrow-nudge" href="#apply">
            {t("primary")}
            <Chevron size={11} />
          </a>
          <a className="btn btn--outline" href="/engines">
            {t("secondary")}
          </a>
        </div>
      </PhotoHero>
      <Strip
        title={t("stripTitle")}
        items={[
          { glyph: "diamond", h: t("strip.trade.h"), p: t("strip.trade.p") },
          { glyph: "target", h: t("strip.sourcing.h"), p: t("strip.sourcing.p") },
          { glyph: "hatch", h: t("strip.fitment.h"), p: t("strip.fitment.p") },
          { glyph: "crate", h: t("strip.delivery.h"), p: t("strip.delivery.p") },
        ]}
      />
      <section className="section section--form" id="apply" aria-labelledby="apply-h">
        <div className="wrap split-form">
          <div className="split-form__intro" data-reveal>
            <p className="eyebrow">{t("applyEyebrow")}</p>
            <h2 id="apply-h" className="h2">
              {t("applyTitle")}
            </h2>
            <p className="muted">{t("applyLine")}</p>
          </div>
          <div className="form-card" data-reveal>
            <LeadForm kind="trade" idPrefix="tr" />
          </div>
        </div>
      </section>
    </main>
  );
}
