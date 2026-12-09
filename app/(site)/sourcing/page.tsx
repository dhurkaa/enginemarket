import { pageAlternates } from "@/lib/seo/alternates";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NextLinks, Steps } from "@/components/site-sections";
import { brandPhoto } from "@/lib/brand-photos";
import { PhotoHero } from "@/components/site-ui";
import { SourcingRequest } from "@/components/sourcing-request";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("sourcing");
  return { title: t("metaTitle"), description: t("metaDescription"), alternates: await pageAlternates("/sourcing") };
}

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function SourcingPage({ searchParams }: Props) {
  const t = await getTranslations("sourcing");
  const tc = await getTranslations("common");
  const link = (key: "sourcing" | "trade" | "delivery" | "standards" | "inventory", href: string) => ({
    href,
    title: tc(`links.${key}.title`),
    text: tc(`links.${key}.text`),
    cta: tc(`links.${key}.cta`),
  });
  const sp = await searchParams;
  const one = (k: string, max: number) => (typeof sp[k] === "string" ? (sp[k] as string).slice(0, max) : "");
  const step = one("step", 1) === "2" ? 2 : 1;
  return (
    <main>
      <PhotoHero id="sourcing-h" title={t("h1")} lead={t("lead")} photo={brandPhoto("n55-blocks")} caption={t("caption")} tone="mono" />

      <section className="section" aria-labelledby="request-h" id="request">
        <div className="wrap">
          <div className="light-panel" data-reveal>
            <div style={{ display: "grid", gap: 4 }}>
              <h2 id="request-h" className="h2">
                {t("formTitle")}
              </h2>
              <p>{t("formLine")}</p>
            </div>
            <SourcingRequest code={one("code", 40)} vehicle={one("vehicle", 200)} step={step} />
          </div>
        </div>
      </section>
      <Steps
        id="how-h"
        title={t("howTitle")}
        intro={t("howIntro")}
        steps={(["1", "2", "3", "4"] as const).map((k) => ({ title: t(`steps.${k}.title`), text: t(`steps.${k}.text`) }))}
      />
      <NextLinks id="next-h" title={tc("next")} items={[link("inventory", "/engines"), link("delivery", "/delivery"), link("standards", "/standards")]} />
    </main>
  );
}
