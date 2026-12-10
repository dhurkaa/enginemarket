import { getTranslations } from "next-intl/server";
import { site } from "@/config/site";
import { analyticsConfig } from "@/lib/analytics/core";
import { Analytics } from "@/components/analytics";
import { SiteHeader } from "@/components/site-header";
import { DemoBanner } from "@/components/demo-banner";
import { SiteFooter } from "@/components/site-footer";
import { JsonLd } from "@/components/json-ld";
import { CompareTray } from "@/components/shortlist";
import "../site.css";
import "../motion.css";
import "../components.css";
import "../commerce.css";
import "../storefront.css";

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  // Usage statistics exist only when a provider is configured, and count nothing before the visitor agrees.
  const analytics = analyticsConfig();
  const tc = analytics ? await getTranslations("consent") : null;
  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Organization",
          name: site.name,
          url: site.url,
          logo: `${site.url}/icon.svg`,
          ...(site.contact.email.published ? { email: site.contact.email.value } : {}),
        }}
      />
      <DemoBanner />
      <SiteHeader />
      <div id="main" tabIndex={-1} style={{ outline: "none" }}>
        {children}
      </div>
      <SiteFooter statistics={analytics !== null} />
      <CompareTray />
      {analytics && tc && <Analytics config={analytics} labels={{ region: tc("region"), text: tc("text"), allow: tc("allow"), deny: tc("deny"), more: tc("more") }} />}
    </>
  );
}
