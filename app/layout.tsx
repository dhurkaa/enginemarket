import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { site } from "@/config/site";
import { Reveal } from "@/components/reveal";
import { fontClasses } from "./fonts";


export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("meta");
  return {
    metadataBase: new URL(site.url),
    title: { default: t("siteTitle"), template: `%s · ${site.name}` },
    description: t("siteDescription"),
    applicationName: site.name,
    openGraph: { type: "website", siteName: site.name, title: t("siteTitle"), description: t("siteDescription"), locale: "en_GB" },
    twitter: { card: "summary_large_image" },
    formatDetection: { telephone: false },
    robots: process.env.NEXT_PUBLIC_NOINDEX === "true" ? { index: false, follow: false } : undefined,
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0e1012",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const locale = await getLocale();
  const t = await getTranslations("nav");
  return (
    <html lang={locale} className={fontClasses} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
      </head>
      <body>
        <a className="skip-link" href="#main">
          {t("skip")}
        </a>
        <NextIntlClientProvider>
          {children}
          <Reveal />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
