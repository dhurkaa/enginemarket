import { headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { LOCALE_HEADER, toLocale, type Locale } from "./config";

type Messages = Record<string, unknown>;
const isGroup = (v: unknown): v is Messages => typeof v === "object" && v !== null && !Array.isArray(v);

/** A translation that lacks a key shows the English text for it rather than the key's name. */
function over(base: Messages, top: Messages): Messages {
  const out: Messages = { ...base };
  for (const [k, v] of Object.entries(top)) {
    const b = base[k];
    out[k] = isGroup(v) && isGroup(b) ? over(b, v) : v;
  }
  return out;
}

export async function messagesFor(locale: Locale): Promise<Messages> {
  const en = (await import("../messages/en.json")).default as unknown as Messages;
  return locale === "en" ? en : over(en, (await import(`../messages/${locale}.json`)).default as unknown as Messages);
}

export default getRequestConfig(async () => {
  // Read from the address by proxy.ts. Requests that do not pass it (the API) are English.
  const locale = toLocale((await headers()).get(LOCALE_HEADER));
  return { locale, messages: await messagesFor(locale), timeZone: "Europe/Bratislava" };
});
