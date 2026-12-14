"use client";

import { useLinker } from "@/i18n/link";
import { createContext, useContext, useLayoutEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Close, Filter, Grid, Rows } from "@/components/icons";
import { useDialog } from "@/components/use-dialog";

type Ctx = { pending: boolean; go: (href: string, opts?: { toResults?: boolean }) => void };
const CatalogCtx = createContext<Ctx>({ pending: false, go: (href) => window.location.assign(href) });

export function CatalogProvider({ children }: { children: ReactNode }) {
  const lp = useLinker();
  const router = useRouter();
  const [pending, start] = useTransition();
  const go: Ctx["go"] = (href, opts) =>
    start(() => {
      router.push(lp(href), { scroll: false });
      if (opts?.toResults) {
        const top = document.getElementById("results")?.getBoundingClientRect().top ?? 0;
        if (top < 0) document.getElementById("results")?.scrollIntoView({ block: "start" });
      }
    });
  return <CatalogCtx.Provider value={{ pending, go }}>{children}</CatalogCtx.Provider>;
}

export function ResultsRegion({ children, labelledBy }: { children: ReactNode; labelledBy: string }) {
  const { pending } = useContext(CatalogCtx);
  return (
    <section id="results" aria-labelledby={labelledBy} aria-busy={pending} data-updating={pending}>
      {children}
    </section>
  );
}

export function LiveLink({ href, toResults, children, ...rest }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; toResults?: boolean }) {
  const lp = useLinker();
  const { go } = useContext(CatalogCtx);
  return (
    <a
      {...rest}
      href={lp(href)}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        go(href, { toResults });
      }}
    >
      {children}
    </a>
  );
}

export type FilterOption = { value: string; label: string; count?: number };
/** One group of tick boxes. `name` is the URL parameter. */
export type FilterGroup = { name: string; legend: string; options: FilterOption[] };
type Chosen = Record<string, string[]>;

/** Parameters that are not filters and survive a filter change. */
const KEEP = ["q", "sort", "view"];

function buildHref(params: URLSearchParams, groups: FilterGroup[], chosen: Chosen) {
  const next = new URLSearchParams();
  for (const k of KEEP) {
    const v = params.get(k);
    if (v) next.set(k, v);
  }
  if (next.get("q") && params.get("car")) next.set("car", params.get("car")!);
  for (const g of groups) (chosen[g.name] ?? []).forEach((v) => next.append(g.name, v));
  const s = next.toString();
  return s ? `/engines?${s}` : "/engines";
}

const readChosen = (params: URLSearchParams, groups: FilterGroup[]): Chosen => Object.fromEntries(groups.map((g) => [g.name, params.getAll(g.name)]));
const toggled = (c: Chosen, name: string, v: string, on: boolean): Chosen => ({
  ...c,
  [name]: on ? [...new Set([...(c[name] ?? []), v])] : (c[name] ?? []).filter((x) => x !== v),
});

function Fieldsets({
  idPrefix,
  groups,
  chosen,
  onChange,
}: {
  idPrefix: string;
  groups: FilterGroup[];
  chosen: Chosen;
  onChange: (name: string, value: string, on: boolean) => void;
}) {
  return (
    <>
      {groups.map((g) => (
        <fieldset key={g.name}>
          <legend>{g.legend}</legend>
          {g.options.map((o) => (
            <label key={o.value} className="check" htmlFor={`${idPrefix}-${g.name}-${o.value}`}>
              <input
                id={`${idPrefix}-${g.name}-${o.value}`}
                type="checkbox"
                name={g.name}
                value={o.value}
                checked={(chosen[g.name] ?? []).includes(o.value)}
                onChange={(e) => onChange(g.name, o.value, e.target.checked)}
              />
              {o.label}
              {o.count != null && (
                <small className="data" aria-hidden="true">
                  {o.count}
                </small>
              )}
            </label>
          ))}
        </fieldset>
      ))}
    </>
  );
}

export function CatalogFilters({ groups, total }: { groups: FilterGroup[]; total: number }) {
  const lp = useLinker();
  const t = useTranslations("catalog");
  const params = useSearchParams();
  const { go, pending } = useContext(CatalogCtx);
  const url = readChosen(params, groups);
  const key = JSON.stringify(url);

  const [chosen, setChosen] = useState(url);
  const [inDrawer, setInDrawer] = useState(url);
  const [synced, setSynced] = useState(key);
  if (synced !== key) {
    setSynced(key);
    setChosen(url);
  }
  const [drawerRef, drawer] = useDialog();
  const count = Object.values(url).reduce((n, v) => n + v.length, 0);
  const none: Chosen = {};

  return (
    <>
      <form className="filters filters--side" action={lp("/engines")} method="get" aria-labelledby="filters-h">
        <h2 id="filters-h">{t("filterTitle")}</h2>
        {KEEP.map((k) => params.get(k) && <input key={k} type="hidden" name={k} value={params.get(k) ?? ""} />)}
        <Fieldsets
          idPrefix="f"
          groups={groups}
          chosen={chosen}
          onChange={(name, v, on) => {
            const next = toggled(chosen, name, v, on);
            setChosen(next);
            go(buildHref(params, groups, next));
          }}
        />
        <div className="filters__actions">
          <noscript>
            <button className="btn btn--red btn--sm btn--block" type="submit">
              {t("apply")}
            </button>
          </noscript>
          <LiveLink className="btn btn--outline btn--sm" href={lp(buildHref(params, groups, none))}>
            {t("reset")}
          </LiveLink>
        </div>
      </form>

      <div className="filters-bar">
        <button
          type="button"
          className="btn btn--outline btn--sm"
          aria-haspopup="dialog"
          aria-controls="filters-drawer"
          onClick={(e) => {
            setInDrawer(url);
            drawer.show(e.currentTarget);
          }}
        >
          <Filter size={16} />
          {t("filtersButton")}
          {count > 0 && <span className="filters-bar__count">{t("filtersActive", { count })}</span>}
        </button>
      </div>

      <dialog id="filters-drawer" ref={drawerRef} className="drawer dialog-anim" aria-labelledby="drawer-h">
        <div className="drawer__panel">
          <div className="drawer__head">
            <h2 id="drawer-h">{t("filterTitle")}</h2>
            <button type="button" className="icon-btn" aria-label={t("close")} onClick={drawer.hide}>
              <Close size={22} />
            </button>
          </div>
          <div className="drawer__body filters">
            <Fieldsets idPrefix="d" groups={groups} chosen={inDrawer} onChange={(name, v, on) => setInDrawer((c) => toggled(c, name, v, on))} />
          </div>
          <div className="drawer__foot">
            <button type="button" className="btn btn--outline" onClick={() => setInDrawer(none)}>
              {t("reset")}
            </button>
            <button
              type="button"
              className="btn btn--red"
              onClick={() => {
                go(buildHref(params, groups, inDrawer), { toResults: true });
                drawer.hide();
              }}
            >
              {pending ? t("updating") : t("apply")}
            </button>
          </div>
          <p className="sr-only" aria-live="polite">
            {t("results", { count: total })}
          </p>
        </div>
      </dialog>
    </>
  );
}

type Chip = { label: string; href: string };

/** Keep a retiring label for its exit only. Its link is inert as soon as the URL changes. */
export function FilterChips({ active }: { active: Chip[] }) {
  const t = useTranslations("catalog");
  const [previous, remember] = useState(active);
  const [leaving, retire] = useState<Chip[]>([]);
  if (previous !== active) {
    remember(active);
    retire(previous.filter((chip) => !active.some((a) => a.label === chip.label)));
  }
  if (!active.length && !leaving.length) return null;
  return (
    <ul className="active-filters">
      {active.map((chip) => (
        <li key={chip.label}>
          <LiveLink href={chip.href} aria-label={t("remove", { label: chip.label })}>
            {chip.label}
            <Close size={14} />
          </LiveLink>
        </li>
      ))}
      {leaving.map((chip) => (
        <li key={chip.label} data-leaving inert aria-hidden="true" onAnimationEnd={() => retire([])}>
          <span>
            {chip.label}
            <Close size={14} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Grid or list. The choice is part of the address, so a shared link opens the same view. */
export function ViewToggle({ value }: { value: "grid" | "list" }) {
  const t = useTranslations("catalog");
  const params = useSearchParams();
  const bounds = useRef<Map<string, DOMRect> | null>(null);
  const visible = () =>
    Array.from(document.querySelectorAll<HTMLElement>("#results [data-listing]"))
      .map((element) => ({ element, rect: element.getBoundingClientRect() }))
      .filter(({ rect }) => rect.bottom > 0 && rect.top < window.innerHeight)
      .slice(0, 8);

  useLayoutEffect(() => {
    const old = bounds.current;
    bounds.current = null;
    if (!old || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Keep travel short even when a result moves several rows. No measurements during animation.
    for (const { element, rect } of visible()) {
      const from = old.get(element.dataset.listing!);
      const dx = from ? Math.max(-32, Math.min(32, from.left - rect.left)) : 0;
      const dy = from ? Math.max(-24, Math.min(24, from.top - rect.top)) : 14;
      element.animate?.(
        [
          { transform: `translate(${dx}px,${dy}px)`, opacity: 0.4 },
          { transform: "none", opacity: 1 },
        ],
        { duration: 260, easing: getComputedStyle(element).getPropertyValue("--ease").trim() || "ease-out" },
      );
    }
  }, [value]);

  const href = (v: "grid" | "list") => {
    const next = new URLSearchParams(params.toString());
    if (v === "list") next.set("view", "list");
    else next.delete("view");
    const s = next.toString();
    return s ? `/engines?${s}` : "/engines";
  };
  return (
    <div
      className="view-toggle"
      role="group"
      aria-label={t("view")}
      onClickCapture={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        bounds.current = new Map(visible().map(({ element, rect }) => [element.dataset.listing!, rect]));
      }}
    >
      <LiveLink href={href("grid")} aria-current={value === "grid" ? "true" : undefined} aria-label={t("viewGrid")} title={t("viewGrid")}>
        <Grid size={18} />
      </LiveLink>
      <LiveLink href={href("list")} aria-current={value === "list" ? "true" : undefined} aria-label={t("viewList")} title={t("viewList")}>
        <Rows size={18} />
      </LiveLink>
    </div>
  );
}

export function SortControl({ options, value }: { options: FilterOption[]; value: string }) {
  const lp = useLinker();
  const t = useTranslations("catalog");
  const params = useSearchParams();
  const { go } = useContext(CatalogCtx);
  const [current, setCurrent] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setCurrent(value);
  }
  return (
    <form className="sort" action={lp("/engines")} method="get">
      {[...params.entries()]
        .filter(([k]) => k !== "sort" && k !== "page")
        .map(([k, v]) => (
          <input key={`${k}=${v}`} type="hidden" name={k} value={v} />
        ))}
      <label htmlFor="sort">{t("sort")}</label>
      <span className="select-wrap">
        <select
          id="sort"
          name="sort"
          value={current}
          onChange={(e) => {
            setCurrent(e.target.value);
            const next = new URLSearchParams(params.toString());
            next.delete("page");
            if (e.target.value === "relevance") next.delete("sort");
            else next.set("sort", e.target.value);
            const s = next.toString();
            go(s ? `/engines?${s}` : "/engines");
          }}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </span>
      <noscript>
        <button className="btn btn--outline btn--sm" type="submit">
          {t("applySort")}
        </button>
      </noscript>
    </form>
  );
}
