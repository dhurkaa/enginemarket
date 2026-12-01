import { getTranslations } from "next-intl/server";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { Search } from "@/components/icons";
import "./site.css";
import "./motion.css";
import "./components.css";
import "./commerce.css";

/** Unknown addresses and withdrawn listings: say so, and put the code search right there. */
export default async function NotFound() {
  const t = await getTranslations("notFound");
  return (
    <>
      <SiteHeader />
      <div id="main" tabIndex={-1} style={{ outline: "none" }}>
        <main>
          <section className="wrap page-head enter" style={{ paddingBlock: "88px 120px", gap: 24 }} aria-labelledby="nf-h">
            <p className="eyebrow">{t("eyebrow")}</p>
            <h1 id="nf-h" className="display display--md" style={{ ["--i" as string]: 1, maxWidth: "14em" }}>
              {t("h1")}
            </h1>
            <p className="lead" style={{ ["--i" as string]: 2 }}>
              {t("line")}
            </p>
            <form className="search" action="/engines" method="get" role="search" style={{ ["--i" as string]: 3 }}>
              <label className="sr-only" htmlFor="nf-q">
                {t("searchLabel")}
              </label>
              <input id="nf-q" name="q" type="search" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder={t("searchHint")} />
              <button type="submit" aria-label={t("search")}>
                <Search size={22} />
              </button>
            </form>
            <p style={{ ["--i" as string]: 4 }}>
              <a className="btn btn--outline btn--sm" href="/">
                {t("home")}
              </a>
            </p>
          </section>
        </main>
      </div>
      <SiteFooter />
    </>
  );
}
