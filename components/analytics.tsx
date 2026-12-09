"use client";

import { useLinker } from "@/i18n/link";
import { useEffect, useState } from "react";
import { CONSENT_KEY, consentValue, eventRequest, readConsent, type AnalyticsConfig, type Consent, type EventName, type EventProps } from "@/lib/analytics/core";

// The browser side of usage statistics (lib/analytics/core.ts explains the rules). Nothing in this file
// does anything until <Analytics> has been given a configuration by the server.

type Win = Window & { __emAnalytics?: AnalyticsConfig };
const OPEN_EVENT = "em:consent-open";

/** A browser that says "do not track" (Global Privacy Control, or the older DNT) has already answered. */
function refusedByBrowser(): boolean {
  const n = navigator as Navigator & { globalPrivacyControl?: boolean; doNotTrack?: string | null };
  return n.globalPrivacyControl === true || n.doNotTrack === "1";
}

function consent(): Consent {
  if (refusedByBrowser()) return "denied";
  try {
    return readConsent(window.localStorage.getItem(CONSENT_KEY));
  } catch {
    // No storage (private mode, blocked): nothing can be remembered, so nothing is sent.
    return "denied";
  }
}

/** Records one event, if statistics are configured and this visitor agreed. Safe to call anywhere in the browser. */
export function track(name: EventName, props: EventProps = {}) {
  if (typeof window === "undefined") return;
  const config = (window as Win).__emAnalytics;
  if (!config || consent() !== "granted") return;
  const req = eventRequest(config, name, props, {
    origin: window.location.origin,
    pathname: window.location.pathname,
    referrer: document.referrer,
    title: document.title,
    language: navigator.language,
    screen: `${window.screen.width}x${window.screen.height}`,
  });
  try {
    // keepalive lets the request finish when the page is being left (add to cart, order placed).
    void fetch(req.url, { method: "POST", headers: { "Content-Type": req.contentType }, body: req.body, keepalive: true, credentials: "omit", mode: "cors" }).catch(() => {});
  } catch {
    // Statistics never get in the way of the page.
  }
}

export interface ConsentLabels {
  region: string;
  text: string;
  allow: string;
  deny: string;
  more: string;
}

/**
 * Mounted once by the storefront layout when statistics are configured. Asks once, remembers the answer in
 * this browser, counts the page view if the answer is yes, and listens for "add to cart" (a plain form that
 * works without scripts, so it cannot report itself).
 */
export function Analytics({ config, labels }: { config: AnalyticsConfig; labels: ConsentLabels }) {
  const lp = useLinker();
  const [ask, setAsk] = useState(false);

  useEffect(() => {
    (window as Win).__emAnalytics = config;
    const state = consent();
    if (state === "granted") track("pageview");
    // Deferred so the question is not part of the first paint.
    const timer = window.setTimeout(() => setAsk(state === null), 0);

    const onSubmit = (e: SubmitEvent) => {
      const form = e.target as HTMLFormElement | null;
      if (!form?.matches?.('form[action="/api/cart"]')) return;
      const data = new FormData(form);
      if (data.get("action") === "add") track("Add to cart", { engine: String(data.get("engineId") ?? "") });
    };
    const onOpen = () => setAsk(true);
    document.addEventListener("submit", onSubmit);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("submit", onSubmit);
      window.removeEventListener(OPEN_EVENT, onOpen);
    };
  }, [config]);

  const choose = (choice: "granted" | "denied") => {
    try {
      window.localStorage.setItem(CONSENT_KEY, consentValue(choice));
    } catch {
      // Cannot be remembered: treated as "no" on the next page.
    }
    setAsk(false);
    if (choice === "granted") track("pageview");
  };

  if (!ask) return null;
  return (
    <section className="consent" aria-label={labels.region}>
      <p className="consent__text">
        {labels.text}{" "}
        <a className="link" href={lp("/legal/cookies")}>
          {labels.more}
        </a>
      </p>
      <div className="consent__actions">
        {/* Two buttons of equal weight: refusing is as easy as agreeing. */}
        <button type="button" className="btn btn--outline btn--sm" onClick={() => choose("denied")}>
          {labels.deny}
        </button>
        <button type="button" className="btn btn--outline btn--sm" onClick={() => choose("granted")}>
          {labels.allow}
        </button>
      </div>
    </section>
  );
}

/** Footer control to see the question again and change the answer. */
export function ConsentLink({ label }: { label: string }) {
  return (
    <button type="button" className="footer-link" onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}>
      {label}
    </button>
  );
}

/** Reports something the server already knows when the page is shown, e.g. a search and how many results it had. */
export function TrackOnce({ name, props }: { name: EventName; props: EventProps }) {
  const key = JSON.stringify(props);
  useEffect(() => {
    // After <Analytics> has stored the configuration (effects of siblings run in order of the tree).
    const timer = window.setTimeout(() => track(name, JSON.parse(key) as EventProps), 0);
    return () => window.clearTimeout(timer);
  }, [name, key]);
  return null;
}
