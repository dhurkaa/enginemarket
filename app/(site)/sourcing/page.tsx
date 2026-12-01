import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { brandPhoto } from "@/lib/brand-photos";
import { Diamond, Engine } from "@/components/icons";
import { PhotoHero } from "@/components/site-ui";
import { SourcingRequest } from "@/components/sourcing-request";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("sourcing");
  return { title: t("metaTitle"), description: t("metaDescription"), alternates: { canonical: "/sourcing" } };
}

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function SourcingPage({ searchParams }: Props) {
  const t = await getTranslations("sourcing");
  const sp = await searchParams;
  const one = (k: string, max: number) => (typeof sp[k] === "string" ? (sp[k] as string).slice(0, max) : "");
  const step = one("step", 1) === "2" ? 2 : 1;
  return (
    <main>
      <PhotoHero id="sourcing-h" eyebrow={t("eyebrow")} title={t("h1")} lead={t("lead")} photo={brandPhoto("n55-blocks")} caption={t("caption")} tone="mono">
        <ul className="tag-row">
          <li className="tag">
            <Engine size={12} />
            {t("tagAssemblies")}
          </li>
          <li className="tag">
            <Diamond size={13} />
            {t("tagComponents")}
          </li>
        </ul>
      </PhotoHero>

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
    </main>
  );
}
