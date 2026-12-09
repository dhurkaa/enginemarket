"use client";

import { useLinker } from "@/i18n/link";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Close, Search } from "@/components/icons";
import type { SuggestBody, Suggestion } from "@/app/api/suggest/route";
import type { CarResult } from "@/lib/inventory/car-stock";

type State = { q: string; items: Suggestion[]; total: number; cars: CarResult[]; status: "idle" | "loading" | "done" | "error" };

export function Finder({
  id,
  defaultValue = "",
  variant = "light",
  keep = {},
}: {
  id: string;
  defaultValue?: string;
  variant?: "light" | "dark";
  keep?: Record<string, string[]>;
}) {
  const lp = useLinker();
  const t = useTranslations("finder");
  const listId = useId();
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [res, setRes] = useState<State>({ q: "", items: [], total: 0, cars: [], status: "idle" });
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const ctrl = useRef<AbortController | null>(null);

  const query = value.trim();

  useEffect(() => {
    window.clearTimeout(timer.current);
    if (query.length < 2) {
      ctrl.current?.abort();
      return;
    }
    timer.current = window.setTimeout(async () => {
      ctrl.current?.abort();
      const c = new AbortController();
      ctrl.current = c;
      setRes((r) => ({ ...r, status: "loading" }));
      try {
        const r = await fetch(`/api/suggest?q=${encodeURIComponent(query)}`, { signal: c.signal });
        if (!r.ok) throw new Error(String(r.status));
        const body = (await r.json()) as SuggestBody;
        setRes({ q: body.q, items: body.items, total: body.total, cars: body.cars ?? [], status: "done" });
        setActive(-1);
      } catch (err) {
        if ((err as Error).name !== "AbortError") setRes((r) => ({ ...r, status: "error" }));
      }
    }, 160);
    return () => window.clearTimeout(timer.current);
  }, [query]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);

  const fresh = res.q === query;
  const items = query.length >= 2 && fresh ? res.items : [];
  const cars = query.length >= 2 && fresh ? res.cars : [];
  const searchHref = `/engines?q=${encodeURIComponent(query)}`;
  const sourcingHref = `/sourcing?code=${encodeURIComponent(query)}`;
  const done = query.length >= 2 && fresh && res.status === "done";
  const options: { key: string; href: string; s: Suggestion | null; car?: CarResult }[] = [
    ...cars.map((c) => ({ key: "car-" + c.id, href: c.href, s: null, car: c })),
    ...items.map((s) => ({ key: s.id, href: s.href, s })),
    ...(done && (items.length > 0 || cars.length === 0) ? [{ key: "all", href: searchHref, s: null }] : []),
    ...(done && items.length === 0 && cars.length === 0 ? [{ key: "source", href: sourcingHref, s: null }] : []),
  ];
  const showList = open && query.length >= 2 && (options.length > 0 || res.status === "loading" || res.status === "error");
  const optId = (i: number) => `${listId}-opt-${i}`;

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (options.length ? (a + 1) % options.length : -1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (options.length ? (a <= 0 ? options.length - 1 : a - 1) : -1));
    } else if (e.key === "Enter" && showList && active >= 0 && options[active]) {
      e.preventDefault();
      window.location.assign(lp(options[active].href));
    } else if (e.key === "Escape") {
      if (showList) setOpen(false);
      else setValue("");
      setActive(-1);
    }
  };

  return (
    <div className={`finder finder--${variant}`} ref={box}>
      <form className={`search${variant === "dark" ? " search--dark" : ""}`} action={lp("/engines")} method="get" role="search">
        <label className="sr-only" htmlFor={id}>
          {t("label")}
        </label>
        {Object.entries(keep).flatMap(([k, vs]) => vs.map((v) => <input key={`${k}=${v}`} type="hidden" name={k} value={v} />))}
        <input
          ref={input}
          id={id}
          name="q"
          type="search"
          value={value}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder={t("placeholder")}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={listId}
          aria-activedescendant={showList && active >= 0 ? optId(active) : undefined}
          onChange={(e) => {
            setValue(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
        />
        {res.status === "loading" && query.length >= 2 && <span className="finder__spinner" aria-hidden="true" />}
        {value && (
          <button
            type="button"
            className="finder__clear"
            aria-label={t("clear")}
            onClick={() => {
              setValue("");
              setActive(-1);
              input.current?.focus();
            }}
          >
            <Close size={16} />
          </button>
        )}
        <button type="submit" aria-label={t("submit")}>
          <Search size={22} />
        </button>
      </form>

      <div className="finder__panel" hidden={!showList}>
        <ul id={listId} role="listbox" aria-label={t("listLabel")}>
          {options.map((o, i) => (
            <li
              key={o.key}
              id={optId(i)}
              role="option"
              aria-selected={i === active}
              data-kind={o.car ? "car" : undefined}
              onPointerEnter={() => setActive(i)}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => window.location.assign(lp(o.href))}
            >
              {o.car ? (
                <>
                  <span className="finder__code">{o.car.name}</span>
                  <span className="finder__meta">
                    {[o.car.chassis, o.car.years].filter(Boolean).join(" · ")}
                    {o.car.chassis || o.car.years ? " · " : ""}
                    {t("carEngine", { family: o.car.family })}
                  </span>
                  <span className={`finder__kind${o.car.count ? "" : " finder__kind--red"}`}>{o.car.count ? t("carCount", { count: o.car.count }) : t("carSource")}</span>
                </>
              ) : o.s ? (
                <>
                  <span className="finder__code">{o.s.code}</span>
                  <span className="finder__meta">
                    {o.s.maker}
                    {o.s.series ? ` · ${t("family", { series: o.s.series })}` : ""}
                  </span>
                  {o.s.kind && <span className="finder__kind">{o.s.kind}</span>}
                </>
              ) : o.key === "all" ? (
                <span className="finder__all">{items.length ? t("all", { count: res.total, q: query }) : t("none", { q: query })}</span>
              ) : (
                <span className="finder__all finder__all--red">{t("source", { q: query })}</span>
              )}
            </li>
          ))}
        </ul>
        {res.status === "loading" && options.length === 0 && <p className="finder__note">{t("loading")}</p>}
        {res.status === "error" && <p className="finder__note">{t("error")}</p>}
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {showList && fresh && res.status === "done" ? (cars.length ? t("countCars", { cars: cars.length, count: items.length }) : t("count", { count: items.length })) : ""}
      </p>
    </div>
  );
}
