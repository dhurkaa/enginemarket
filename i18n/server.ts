import "server-only";
import { getLocale } from "next-intl/server";
import { localePath, toLocale, type Locale } from "./config";

/** The page's language, in an async server component, route handler or generateMetadata. */
export const pageLocale = async (): Promise<Locale> => toLocale(await getLocale());

/** `const lp = await linker()` then `href={lp("/engines")}`: addresses in the page's language. */
export async function linker(): Promise<(href: string) => string> {
  const locale = await pageLocale();
  return (href) => localePath(locale, href);
}
