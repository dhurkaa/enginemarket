import { LanguageSwitch } from "@/components/language-switch";
import { linker, pageLocale } from "@/i18n/server";
import { getTranslations } from "next-intl/server";
import { site } from "@/config/site";
import { Logo } from "@/components/brand";
import { ConsentLink } from "@/components/analytics";
import { countryName } from "@/lib/documents/model";
import { paymentMethods } from "@/lib/orders/eligibility";
import { publicReviewStats } from "@/lib/reviews/service";
import { getPublicSettings } from "@/lib/settings";

/**
 * The foot of every page: where to go, how to reach the business, who the business is, how an order is paid.
 * Every fact is shown only when it is set: contact details and the company's registered details come from
 * Admin → Settings, payment methods only when ordering is switched on and a method is really available, the
 * reviews link only when there is a review to read. Nothing here is written by hand.
 */
export async function SiteFooter({ statistics = false }: { statistics?: boolean }) {
  const lp = await linker();
  const locale = await pageLocale();
  const t = await getTranslations("footer");
  const tn = await getTranslations("nav");
  const [s, reviews] = await Promise.all([getPublicSettings(), publicReviewStats()]);

  const { email, phone, whatsapp, hours, address } = s.contact;
  const c = s.company;
  const companyAddress = [c.street, [c.postcode, c.town].filter(Boolean).join(" "), c.country].filter(Boolean).join(", ");
  // The registered details as one line, only once there is a legal name to head it.
  const company = c.legalName
    ? [c.legalName, c.street && c.town ? companyAddress : "", c.registerNumber ? t("regNo", { no: c.registerNumber }) : "", c.vatId ? t("vatId", { id: c.vatId }) : ""].filter(
        Boolean,
      )
    : [];
  const methods = s.ordering.enabled ? paymentMethods(s) : [];
  const tel = (n: string) => n.replace(/[^+\d]/g, "");

  const columns: { title: string; links: { href: string; label: string }[] }[] = [
    {
      title: t("nav.buy"),
      links: [
        { href: "/engines", label: tn("engines") },
        { href: "/#finder-h", label: t("findByCar") },
        { href: "/sourcing", label: tn("sourcing") },
        { href: "/saved", label: tn("savedMenu") },
      ],
    },
    {
      title: t("nav.service"),
      links: [
        { href: "/delivery", label: tn("delivery") },
        { href: "/standards", label: tn("standards") },
        { href: "/workshops", label: tn("workshops") },
      ],
    },
    {
      title: t("nav.company"),
      links: [{ href: "/about", label: tn("about") }, ...(reviews.count > 0 ? [{ href: "/reviews", label: t("reviews") }] : []), { href: "/contact", label: t("contact") }],
    },
  ];

  return (
    <footer className="site-footer">
      <div className="wrap">
        <div className="site-footer__top">
          <div className="site-footer__brand">
            <Logo label={tn("home")} small />
            <p>{t("tagline")}</p>
            {site.baseCountry.published && <p className="site-footer__base">{t("stock", { country: countryName(site.defaultCountry, locale) })}</p>}
          </div>

          <nav className="site-footer__nav" aria-label={t("navLabel")}>
            {columns.map((col) => (
              <div key={col.title}>
                <h2>{col.title}</h2>
                <ul>
                  {col.links.map((l) => (
                    <li key={l.href}>
                      <a href={lp(l.href)}>{l.label}</a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>

          {(email || phone || whatsapp || hours || address) && (
            <div className="site-footer__contact" data-testid="footer-contact">
              <h2>{t("nav.contact")}</h2>
              <ul>
                {email && (
                  <li>
                    <a href={`mailto:${email}`}>{email}</a>
                  </li>
                )}
                {phone && (
                  <li>
                    <a href={`tel:${tel(phone)}`} className="tnum">
                      {phone}
                    </a>
                  </li>
                )}
                {whatsapp && (
                  <li>
                    <a href={`https://wa.me/${tel(whatsapp).replace("+", "")}`} rel="noopener noreferrer">
                      {t("whatsapp")} <span className="tnum">{whatsapp}</span>
                    </a>
                  </li>
                )}
                {hours && <li>{hours}</li>}
                {address && <li>{address}</li>}
              </ul>
            </div>
          )}
        </div>

        {(company.length > 0 || methods.length > 0) && (
          <div className="site-footer__facts">
            {company.length > 0 && (
              <p data-testid="footer-company">
                {company.map((part, i) => (
                  <span key={part}>
                    {i > 0 && <span aria-hidden="true"> · </span>}
                    {part}
                  </span>
                ))}
              </p>
            )}
            {methods.length > 0 && (
              <p data-testid="footer-payment">
                {t("payment")}: {new Intl.ListFormat(locale, { style: "long", type: "conjunction" }).format(methods.map((m) => t(`methods.${m}`)))}
              </p>
            )}
          </div>
        )}

        <LanguageSwitch label={t("language")} />
        <div className="site-footer__legal">
          <p>{t("rights", { year: new Date().getFullYear() })}</p>
          <nav aria-label={t("legal")}>
            <ul>
              <li>
                <a href={lp("/legal/terms")}>{t("terms")}</a>
              </li>
              <li>
                <a href={lp("/legal/privacy")}>{t("privacy")}</a>
              </li>
              <li>
                <a href={lp("/legal/cookies")}>{t("cookies")}</a>
              </li>
              <li>
                <a href={lp("/legal/imprint")}>{t("imprint")}</a>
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
