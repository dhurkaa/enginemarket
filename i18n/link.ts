import { useLocale } from "next-intl";
import { localePath, toLocale, type Locale } from "./config";

// For client components and for server components that are not async (both may use hooks).

export const usePageLocale = (): Locale => toLocale(useLocale());

/** `const lp = useLinker()` then `href={lp("/engines")}`: addresses in the page's language. */
export function useLinker(): (href: string) => string {
  const locale = usePageLocale();
  return (href) => localePath(locale, href);
}
