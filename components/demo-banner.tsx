import { getTranslations } from "next-intl/server";
import { demoMode } from "@/lib/demo";

/**
 * Shown on every page of the storefront while the server runs in demo mode (lib/demo.ts), and on nothing
 * else: a band at the top that says what this is, and a tab at the edge of the window that stays in view
 * while the page scrolls, so that no screenshot of a demo page can pass for the shop.
 */
export async function DemoBanner() {
  if (!demoMode()) return null;
  const t = await getTranslations("demo");
  return (
    <>
      <p className="demo-band" role="note" data-testid="demo-banner">
        <strong>{t("tag")}</strong> {t("banner")}
      </p>
      <span className="demo-tab" aria-hidden="true">
        {t("tag")}
      </span>
    </>
  );
}
