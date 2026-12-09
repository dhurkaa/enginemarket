"use client";

import { useLinker } from "@/i18n/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Bookmark, Close } from "@/components/icons";
import { clear, COMPARE_MAX, compareHref, recordView, remove, useList, type ListName, type ShortItem } from "@/lib/shortlist";
import type { EngineSummary } from "@/lib/inventory/summary";
import { EngineCard } from "@/components/engine-card";

const noSubscribe = () => () => {};
const useInBrowser = () =>
  useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );

/** Remembers that this listing was opened. Renders nothing. */
export function RecordView({ item }: { item: ShortItem }) {
  useEffect(() => recordView(item), [item.id, item.label]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** The comparison list, docked at the foot of the page while it holds anything. */
export function CompareTray() {
  const lp = useLinker();
  const t = useTranslations("shortlist");
  const items = useList("compare");
  const inBrowser = useInBrowser();
  const show = items.length > 0;
  useEffect(() => {
    document.body.classList.toggle("has-compare-tray", show);
    return () => document.body.classList.remove("has-compare-tray");
  }, [show]);
  if (!inBrowser) return null;
  return createPortal(
    <aside className="compare-tray" aria-label={t("trayLabel")} data-show={show} aria-hidden={!show} inert={!show}>
      <p className="compare-tray__count label" aria-live="polite">
        {t("trayCount", { count: items.length, max: COMPARE_MAX })}
      </p>
      <ul className="compare-tray__items">
        {items.map((x) => (
          <li key={x.id}>
            <span className="data">{x.label}</span>
            <button type="button" aria-label={t("uncompare", { label: x.label })} onClick={() => remove("compare", x.id)}>
              <Close size={14} />
            </button>
          </li>
        ))}
      </ul>
      <div className="compare-tray__actions">
        <button type="button" className="btn btn--outline btn--sm" onClick={() => clear("compare")}>
          {t("clear")}
        </button>
        {items.length >= 2 ? (
          <a className="btn btn--red btn--sm" href={lp(compareHref(items))}>
            {t("compareNow")}
          </a>
        ) : (
          <span className="btn btn--red btn--sm" aria-disabled="true" role="link">
            {t("addOneMore")}
          </span>
        )}
      </div>
    </aside>,
    document.body,
  );
}

type Loaded = { key: string; items: EngineSummary[]; state: "loading" | "done" | "error" };

/** Fetches what the listings in a browser-side list look like now. Listings since unpublished drop out. */
function useSummaries(list: ShortItem[], skip?: string): Loaded {
  const ids = list.filter((x) => x.id !== skip).map((x) => x.id);
  const key = ids.join(",");
  const [loaded, setLoaded] = useState<Loaded>({ key: "", items: [], state: "loading" });
  useEffect(() => {
    if (!key) return;
    let live = true;
    fetch(`/api/stock/summary?ids=${key}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { items: EngineSummary[] }) => live && setLoaded({ key, items: d.items, state: "done" }))
      .catch(() => live && setLoaded({ key, items: [], state: "error" }));
    return () => {
      live = false;
    };
  }, [key]);
  if (!key) return { key, items: [], state: "done" };
  return loaded.key === key ? loaded : { key, items: [], state: "loading" };
}

/** A row of cards from the visitor's own lists. Renders nothing while the list is empty. */
export function ShortlistStrip({ list, title, skip, action }: { list: ListName; title: string; skip?: string; action?: React.ReactNode }) {
  const items = useList(list);
  const { items: cards, state } = useSummaries(items, skip);
  if (state !== "done" || cards.length === 0) return null;
  return (
    <section className="strip" aria-labelledby={`strip-${list}`}>
      <div className="strip__head">
        <h2 id={`strip-${list}`} className="h2">
          {title}
        </h2>
        {action}
      </div>
      <ul className="cards cards--strip">
        {cards.slice(0, 4).map((s) => (
          <li key={s.id}>
            <EngineCard s={s} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The Saved page: saved listings, and what to do when there are none. */
export function SavedList({ empty }: { empty: React.ReactNode }) {
  const t = useTranslations("shortlist");
  const saved = useList("saved");
  const inBrowser = useInBrowser();
  const { items: cards, state } = useSummaries(saved);
  if (!inBrowser || (saved.length > 0 && state === "loading"))
    return (
      <p className="muted" role="status">
        {t("loading")}
      </p>
    );
  if (state === "error")
    return (
      <p className="notice-line notice-line--bad" role="alert">
        {t("error")}
      </p>
    );
  if (cards.length === 0) return <>{empty}</>;
  return (
    <>
      <div className="results-bar">
        <p role="status" className="tnum">
          {t("savedCount", { count: cards.length })}
        </p>
        <button type="button" className="btn btn--outline btn--sm" onClick={() => clear("saved")}>
          {t("clearSaved")}
        </button>
      </div>
      <ul className="cards">
        {cards.map((s) => (
          <li key={s.id}>
            <EngineCard s={s} heading="h2" />
          </li>
        ))}
      </ul>
    </>
  );
}

/** Header link to the Saved page, with the count once something is saved. */
export function SavedLink({ label }: { label: (count: number) => string }) {
  const lp = useLinker();
  const n = useList("saved").length;
  return (
    <a className="icon-btn cart-btn saved-btn" href={lp("/saved")} aria-label={label(n)}>
      <Bookmark size={21} filled={n > 0} />
      {n > 0 && (
        <span className="cart-btn__count tnum" aria-hidden="true">
          {n}
        </span>
      )}
    </a>
  );
}
