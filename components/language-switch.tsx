"use client";

import { usePathname } from "next/navigation";
import { localeNames, localePath, locales, routeLocale } from "@/i18n/config";

/**
 * The same page in each language. Plain links: they work without scripts and are what search engines follow.
 * Each name is written in its own language and marked as such for screen readers.
 */
export function LanguageSwitch({ label }: { label: string }) {
  const { locale, path } = routeLocale(usePathname());
  return (
    <nav className="lang-switch" aria-label={label}>
      <ul>
        {locales.map((l) => (
          <li key={l}>
            <a href={localePath(l, path)} hrefLang={l} lang={l} aria-current={l === locale ? "true" : undefined}>
              {localeNames[l]}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
