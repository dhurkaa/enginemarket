import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/brand";
import { ConsentLink } from "@/components/analytics";

export async function SiteFooter({ statistics = false }: { statistics?: boolean }) {
  const t = await getTranslations("footer");
  const tn = await getTranslations("nav");
  return (
    <footer className="site-footer">
      <div className="wrap">
        <div className="site-footer__row">
          <Logo label={tn("home")} small />
          <p>{t("tagline")}</p>
          <div className="site-footer__links">
            <a href="/reviews">{t("reviews")}</a>
            <a href="/contact">{t("contact")}</a>
          </div>
        </div>
        <div className="site-footer__legal">
          <p>{t("rights", { year: new Date().getFullYear() })}</p>
          <nav aria-label={t("legal")}>
            <ul>
              <li>
                <a href="/legal/terms">{t("terms")}</a>
              </li>
              <li>
                <a href="/legal/privacy">{t("privacy")}</a>
              </li>
              <li>
                <a href="/legal/cookies">{t("cookies")}</a>
              </li>
              <li>
                <a href="/legal/imprint">{t("imprint")}</a>
              </li>
              {statistics && (
                <li>
                  <ConsentLink label={t("statistics")} />
                </li>
              )}
            </ul>
          </nav>
        </div>
      </div>
    </footer>
  );
}
