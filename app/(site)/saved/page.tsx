import { linker } from "@/i18n/server";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SavedList, ShortlistStrip } from "@/components/shortlist";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("shortlist");
  return { title: t("savedMeta"), robots: { index: false, follow: true } };
}

export default async function SavedPage() {
  const lp = await linker();
  const t = await getTranslations("shortlist");
  return (
    <main className="collection">
      <div className="wrap">
        <header className="page-head seq">
          <h1 className="display display--md" data-seq style={{ ["--d" as string]: "80ms" }}>
            {t("savedTitle")}
          </h1>
          <p className="lead" data-seq style={{ ["--d" as string]: "200ms" }}>
            {t("savedLead")}
          </p>
        </header>
        <div style={{ paddingBottom: 72 }}>
          <SavedList
            empty={
              <div className="empty">
                <h2 className="h3">{t("savedEmptyTitle")}</h2>
                <p className="muted">{t("savedEmptyLine")}</p>
                <a className="btn btn--red btn--sm" href={lp("/engines")}>
                  {t("savedBrowse")}
                </a>
              </div>
            }
          />
        </div>
        <ShortlistStrip list="recent" title={t("recentTitle")} />
      </div>
    </main>
  );
}
