"use client";

import { createContext, useContext, useState, useTransition, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Close, Filter } from "@/components/icons";
import { useDialog } from "@/components/use-dialog";

type Ctx = { pending: boolean; go: (href: string, opts?: { toResults?: boolean }) => void };
const CatalogCtx = createContext<Ctx>({ pending: false, go: (href) => window.location.assign(href) });

export function CatalogProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go: Ctx["go"] = (href, opts) =>
    start(() => {
      router.push(href, { scroll: false });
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
  const { go } = useContext(CatalogCtx);
  return (
    <a
      {...rest}
      href={href}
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

export type FilterOption = { value: string; label: string };

function buildHref(params: URLSearchParams, brands: string[], types: string[]) {
  const next = new URLSearchParams();
  const q = params.get("q");
  const sort = params.get("sort");
  const car = params.get("car");
  if (q) next.set("q", q);
  if (q && car) next.set("car", car);
  brands.forEach((b) => next.append("brand", b));
  types.forEach((t) => next.append("type", t));
  if (sort) next.set("sort", sort);
  const s = next.toString();
  return s ? `/engines?${s}` : "/engines";
}

function Fieldsets({
  idPrefix,
  brandOptions,
  typeOptions,
  brands,
  types,
  onChange,
}: {
  idPrefix: string;
  brandOptions: FilterOption[];
  typeOptions: FilterOption[];
  brands: string[];
  types: string[];
  onChange: (name: "brand" | "type", value: string, on: boolean) => void;
}) {
  const t = useTranslations("catalog");
  const group = (name: "brand" | "type", legend: string, opts: FilterOption[], selected: string[]) => (
    <fieldset>
      <legend>{legend}</legend>
      {opts.map((o) => (
        <label key={o.value} className="check" htmlFor={`${idPrefix}-${name}-${o.value}`}>
          <input
            id={`${idPrefix}-${name}-${o.value}`}
            type="checkbox"
            name={name}
            value={o.value}
            checked={selected.includes(o.value)}
            onChange={(e) => onChange(name, o.value, e.target.checked)}
          />
          {o.label}
        </label>
      ))}
    </fieldset>
  );
  return (
    <>
      {group("brand", t("manufacturer"), brandOptions, brands)}
      {group("type", t("productType"), typeOptions, types)}
    </>
  );
}

export function CatalogFilters({ brandOptions, typeOptions, total }: { brandOptions: FilterOption[]; typeOptions: FilterOption[]; total: number }) {
  const t = useTranslations("catalog");
  const params = useSearchParams();
  const { go, pending } = useContext(CatalogCtx);
  const urlBrands = params.getAll("brand");
  const urlTypes = params.getAll("type");
  const key = `${urlBrands.join(",")}|${urlTypes.join(",")}`;

  const [brands, setBrands] = useState(urlBrands);
  const [types, setTypes] = useState(urlTypes);
  const [dBrands, setDBrands] = useState(urlBrands);
  const [dTypes, setDTypes] = useState(urlTypes);
  const [synced, setSynced] = useState(key);
  if (synced !== key) {
    setSynced(key);
    setBrands(urlBrands);
    setTypes(urlTypes);
  }
  const [drawerRef, drawer] = useDialog();

  const toggle = (list: string[], v: string, on: boolean) => (on ? [...new Set([...list, v])] : list.filter((x) => x !== v));
  const count = urlBrands.length + urlTypes.length;

  return (
    <>
      <form className="filters filters--side" action="/engines" method="get" aria-labelledby="filters-h">
        <h2 id="filters-h">{t("filterTitle")}</h2>
        {params.get("q") && <input type="hidden" name="q" value={params.get("q") ?? ""} />}
        {params.get("sort") && <input type="hidden" name="sort" value={params.get("sort") ?? ""} />}
        <Fieldsets
          idPrefix="f"
          brandOptions={brandOptions}
          typeOptions={typeOptions}
          brands={brands}
          types={types}
          onChange={(name, v, on) => {
            const nb = name === "brand" ? toggle(brands, v, on) : brands;
            const nt = name === "type" ? toggle(types, v, on) : types;
            setBrands(nb);
            setTypes(nt);
            go(buildHref(params, nb, nt));
          }}
        />
        <div className="filters__actions">
          <noscript>
            <button className="btn btn--red btn--sm btn--block" type="submit">
              {t("apply")}
            </button>
          </noscript>
          <LiveLink className="btn btn--outline btn--sm" href={buildHref(params, [], [])}>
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
            setDBrands(urlBrands);
            setDTypes(urlTypes);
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
            <Fieldsets
              idPrefix="d"
              brandOptions={brandOptions}
              typeOptions={typeOptions}
              brands={dBrands}
              types={dTypes}
              onChange={(name, v, on) => (name === "brand" ? setDBrands((b) => toggle(b, v, on)) : setDTypes((x) => toggle(x, v, on)))}
            />
          </div>
          <div className="drawer__foot">
            <button
              type="button"
              className="btn btn--outline"
              onClick={() => {
                setDBrands([]);
                setDTypes([]);
              }}
            >
              {t("reset")}
            </button>
            <button
              type="button"
              className="btn btn--red"
              onClick={() => {
                go(buildHref(params, dBrands, dTypes), { toResults: true });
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

export function SortControl({ options, value }: { options: FilterOption[]; value: string }) {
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
    <form className="sort" action="/engines" method="get">
      {params.get("q") && <input type="hidden" name="q" value={params.get("q") ?? ""} />}
      {params.getAll("brand").map((b) => (
        <input key={b} type="hidden" name="brand" value={b} />
      ))}
      {params.getAll("type").map((k) => (
        <input key={k} type="hidden" name="type" value={k} />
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
