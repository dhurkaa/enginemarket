import { pageAlternates } from "@/lib/seo/alternates";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { site } from "@/config/site";
import { NextLinks, Steps } from "@/components/site-sections";
import { brandPhoto } from "@/lib/brand-photos";
import { Chevron } from "@/components/icons";
import { DeliveryRequest } from "@/components/delivery-request";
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
    <main className="service">
      <PhotoHero id="delivery-h" title={t("h1")} lead={t("lead")} photo={brandPhoto("blocks-on-pallets")} caption={t("caption")} position="60% 35%">
        <a className="btn btn--red arrow-nudge" href="#request">
          {t("cta")}
          <Chevron size={11} />
        </a>
      </PhotoHero>
      <Steps id="how-h" title={t("howTitle")} steps={(["1", "2", "3", "4"] as const).map((k) => ({ title: t(`steps.${k}.title`), text: t(`steps.${k}.text`) }))} band={false} />
      <DeliveryRequest countries={countries} origin={site.baseCountry.published ? site.baseCountry.value : undefined} />
      <NextLinks id="next-h" title={tc("next")} items={[link("inventory", "/engines"), link("sourcing", "/sourcing"), link("standards", "/standards")]} />
    </main>
  );
}
