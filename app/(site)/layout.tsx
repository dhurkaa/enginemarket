import { site } from "@/config/site";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { JsonLd } from "@/components/json-ld";
import "../site.css";
import "../motion.css";
import "../components.css";
import "../commerce.css";

/** The public site: header, page, footer. The admin has its own chrome (app/admin). */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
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
      <SiteHeader />
      <div id="main" tabIndex={-1} style={{ outline: "none" }}>
        {children}
      </div>
      <SiteFooter />
    </>
  );
}
