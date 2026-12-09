/**
 * Usage statistics, kept small and private:
 *   - Off unless a provider is configured (Plausible or Umami).
 *   - Nothing is sent before the visitor agrees; a browser that signals "do not track" is taken as a no.
 *   - No script from the provider runs on the site. The site sends each event itself to the provider's
 *     documented endpoint, so the Content Security Policy stays as strict as without statistics.
 *   - No cookies. What is sent: the page's path (never its query string, never an order reference), the
 *     referring site, and the event's name with a few plain properties.
 *
 * This file is pure and shared by server and browser; the browser side is components/analytics.tsx.
 */

export type AnalyticsProvider = "plausible" | "umami";

export interface AnalyticsConfig {
  provider: AnalyticsProvider;
  /** Where events are posted, e.g. https://plausible.io/api/event. */
  endpoint: string;
  /** Plausible: the site's domain as registered there. Umami: the website id. */
  site: string;
}

type Env = Record<string, string | undefined>;

const PATHS: Record<AnalyticsProvider, string> = { plausible: "/api/event", umami: "/api/send" };

/** The statistics settings, or null when statistics are off or the settings are not usable. */
export function analyticsConfig(env: Env = process.env): AnalyticsConfig | null {
  const provider = (env.ANALYTICS_PROVIDER ?? "").trim().toLowerCase();
  const site = (env.ANALYTICS_SITE ?? "").trim();
  if ((provider !== "plausible" && provider !== "umami") || !site) return null;
  let host: URL;
  try {
    host = new URL((env.ANALYTICS_HOST ?? "").trim());
  } catch {
    return null;
  }
  if (host.protocol !== "https:" && host.protocol !== "http:") return null;
  return { provider, endpoint: `${host.origin}${PATHS[provider]}`, site };
}

/** The origin the browser must be allowed to connect to, for the Content Security Policy. */
export const analyticsOrigin = (env: Env = process.env) => {
  const c = analyticsConfig(env);
  return c ? new URL(c.endpoint).origin : null;
};

export type EventName = "pageview" | "Search" | "Enquiry sent" | "Add to cart" | "Order placed";
export type EventProps = Record<string, string | number | boolean>;

export interface PageContext {
  /** location.origin */
  origin: string;
  /** location.pathname */
  pathname: string;
  referrer: string;
  title: string;
  language: string;
  screen: string;
}

/**
 * The path as statistics see it: private pages lose what identifies them. An order's address carries its
 * reference, a payment page its session; both are replaced by the page's kind.
 */
export function publicPath(pathname: string): string {
  if (/^\/orders\/[^/]+/.test(pathname)) return "/orders/[order]";
  if (/^\/pay\/[^/]+\/[^/]+/.test(pathname)) return pathname.replace(/^(\/pay\/[^/]+)\/.*$/, "$1/[session]");
  return pathname || "/";
}

/** The referring page, only when it is another site, and without its query string. */
export function publicReferrer(referrer: string, origin: string): string {
  try {
    const r = new URL(referrer);
    return r.origin === origin ? "" : `${r.origin}${r.pathname}`;
  } catch {
    return "";
  }
}

/**
 * What a visitor searched for, when it is safe to keep: an engine code or a car name. Anything long, a VIN
 * (17 characters, identifies one vehicle and through it a person), an e-mail address or a phone number
 * is recorded only as "other".
 */
export function searchTerm(q: string): string {
  const s = q.trim().replace(/\s+/g, " ");
  if (!s) return "";
  if (s.length > 24 || !/^[\p{L}\p{N} .\-/]+$/u.test(s)) return "other";
  const compact = s.replace(/[ .\-/]/g, "");
  if (/^[A-HJ-NPR-Z0-9]{17}$/i.test(compact)) return "other";
  if (/^\+?\d{7,}$/.test(compact)) return "other";
  return s.toUpperCase();
}

/** The HTTP request for one event, in the provider's own format. */
export function eventRequest(c: AnalyticsConfig, name: EventName, props: EventProps, page: PageContext): { url: string; contentType: string; body: string } {
  const path = publicPath(page.pathname);
  const referrer = publicReferrer(page.referrer, page.origin);
  const clean = Object.fromEntries(
    Object.entries(props)
      .slice(0, 12)
      .map(([k, v]) => [k, typeof v === "string" ? v.slice(0, 80) : v]),
  );
  if (c.provider === "plausible") {
    // text/plain is accepted by Plausible and keeps the request "simple": no preflight, nothing to configure.
    return {
      url: c.endpoint,
      contentType: "text/plain",
      body: JSON.stringify({ name, url: `${page.origin}${path}`, domain: c.site, ...(referrer ? { referrer } : {}), ...(Object.keys(clean).length ? { props: clean } : {}) }),
    };
  }
  return {
    url: c.endpoint,
    contentType: "application/json",
    body: JSON.stringify({
      type: "event",
      payload: {
        website: c.site,
        hostname: new URL(page.origin).hostname,
        url: path,
        title: page.title.slice(0, 120),
        referrer,
        language: page.language,
        screen: page.screen,
        // Umami: a page view is an event without a name.
        ...(name === "pageview" ? {} : { name, ...(Object.keys(clean).length ? { data: clean } : {}) }),
      },
    }),
  };
}

// --- consent ------------------------------------------------------------------------------------------------

export const CONSENT_KEY = "em_consent";
/** A choice is asked again after a year. */
const CONSENT_DAYS = 365;

export type Consent = "granted" | "denied" | null;

export const consentValue = (choice: "granted" | "denied", now = Date.now()) => `${choice}:${now}`;

export function readConsent(stored: string | null, now = Date.now()): Consent {
  const m = (stored ?? "").match(/^(granted|denied):(\d{10,16})$/);
  if (!m) return null;
  if (now - Number(m[2]) > CONSENT_DAYS * 86_400_000) return null;
  return m[1] as Consent;
}
