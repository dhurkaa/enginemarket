"use client";

import { useLinker } from "@/i18n/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { routeLocale } from "@/i18n/config";
import { useTranslations } from "next-intl";
import { Logo } from "@/components/brand";
import { Arrow, Chevron, Close, Menu, Search } from "@/components/icons";
import { useDialog } from "@/components/use-dialog";
import { SavedLink } from "@/components/shortlist";

export const NAV = [
  { href: "/engines", key: "engines" },
  { href: "/sourcing", key: "sourcing" },
  { href: "/workshops", key: "workshops" },
  { href: "/standards", key: "standards" },
  { href: "/delivery", key: "delivery" },
  { href: "/about", key: "about" },
  { href: "/contact", key: "contact" },
] as const;

const noSubscribe = () => () => {};
function readCartCount(): number {
  const m = document.cookie.match(/(?:^|; )em_cart=([^;]*)/);
  return m ? decodeURIComponent(m[1]).split(",").filter(Boolean).length : 0;
}

export function SiteHeader() {
  const lp = useLinker();
  const t = useTranslations("nav");
  // The address without its language: /sk/engines is the Engines page.
  const path = routeLocale(usePathname()).path;

  const sentinel = useRef<HTMLSpanElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const [menuRef, menu] = useDialog();
  const hideMenu = menu.hide;

  const cartCount = useSyncExternalStore(noSubscribe, readCartCount, () => 0);

  useEffect(() => {
    const s = sentinel.current;
    if (!s || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(([e]) => setScrolled(!e.isIntersecting));
    io.observe(s);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    hideMenu();
  }, [path, hideMenu]);

  const current = (href: string) => (path === href || path.startsWith(`${href}/`) ? "page" : undefined);
  const cartLabel = t("cart", { count: cartCount });

  return (
    <>
      <span ref={sentinel} aria-hidden="true" style={{ position: "absolute", top: 0, left: 0, width: 1, height: 1 }} />
      <header className="site-header" data-scrolled={scrolled}>
        <div className="wrap site-header__row">
          <Logo label={t("home")} />
          <DesktopNavigation path={path} />
          <div className="header-actions">
            <a className="icon-btn" href={lp("/engines#search")} aria-label={t("search")}>
              <Search size={22} />
            </a>
            <SavedLink label={(count) => t("saved", { count })} />
            {cartCount > 0 && (
              <a className="icon-btn cart-btn" href={lp("/cart")} aria-label={cartLabel} aria-current={current("/cart")}>
                <CartIcon />
                <span className="cart-btn__count tnum" aria-hidden="true">
                  {cartCount}
                </span>
              </a>
            )}
            <a className="btn btn--red btn--sm header-cta" href={lp("/contact?type=quote")}>
              {t("cta")}
            </a>
            <button
              className="icon-btn menu-button"
              type="button"
              aria-expanded={menu.open}
              aria-controls="menu-sheet"
              aria-label={t("open")}
              onClick={(e) => menu.show(e.currentTarget)}
            >
              <Menu size={22} />
            </button>
          </div>
        </div>

        <dialog id="menu-sheet" ref={menuRef} className="menu-sheet dialog-anim" aria-label={t("main")}>
          <div className="wrap">
            <div className="menu-sheet__head">
              <Logo label={t("home")} />
              <button className="icon-btn" type="button" aria-label={t("close")} onClick={menu.hide}>
                <Close size={22} />
              </button>
            </div>
            <nav aria-label={t("main")}>
              {NAV.map((n, i) => (
                <a key={n.href} href={lp(n.href)} aria-current={current(n.href)} style={{ ["--i" as string]: i }}>
                  {t(n.key)}
                  <Arrow size={22} />
                </a>
              ))}
              <a href={lp("/saved")} aria-current={current("/saved")} style={{ ["--i" as string]: NAV.length }}>
                {t("savedMenu")}
                <Arrow size={22} />
              </a>
              {cartCount > 0 && (
                <a href={lp("/cart")} aria-current={current("/cart")} style={{ ["--i" as string]: NAV.length + 1 }}>
                  {cartLabel}
                  <span aria-hidden="true">{String(cartCount).padStart(2, "0")}</span>
                </a>
              )}
            </nav>
            <div className="menu-sheet__cta" style={{ marginTop: 28, ["--i" as string]: NAV.length + 2 }}>
              <a className="btn btn--red btn--block" href={lp("/contact?type=quote")}>
                {t("cta")}
              </a>
            </div>
          </div>
        </dialog>
      </header>
    </>
  );
}

const CartIcon = () => (
  <svg width="22" height="22" viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path d="M2.5 3.5h2l1.6 9h9.4l1.5-6.5H5.4" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    <circle cx="7.5" cy="16" r="1.25" fill="currentColor" />
    <circle cx="14.5" cy="16" r="1.25" fill="currentColor" />
  </svg>
);
function DesktopNavigation({ path }: { path: string }) {
  const lp = useLinker();
  const t = useTranslations();
  const nav = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const timer = useRef<number>(undefined);
  const [expanded, setExpanded] = useState(false);
  const locations = [
    ["/engines", t("catalog.title")],
    ["/#finder-h", t("footer.findByCar")],
    ["/engines?brand=bmw", "BMW"],
    ["/engines?brand=mercedes-benz", "Mercedes-Benz / AMG"],
    ["/engines?type=assembly", t("catalog.assemblies")],
    ["/engines?type=components", t("catalog.components")],
  ];
  function point(target: HTMLElement | null) {
    const el = nav.current;
    if (!el) return;
    const item = target?.closest<HTMLElement>("[data-target]") ?? el.querySelector<HTMLElement>('[aria-current="page"]');
    el.style.setProperty("--nav-x", (item?.offsetLeft ?? 0) + "px");
    el.style.setProperty("--nav-length", (item?.offsetWidth ?? 0) + "px");
    el.dataset.measured = "true";
  }
  function dismiss() {
    window.clearTimeout(timer.current);
    setExpanded(false);
  }
  useEffect(() => {
    const el = nav.current;
    if (!el) return;
    const current = () => point(null);
    current();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(current);
    observer?.observe(el);
    const outside = (e: Event) => {
      if (!el.contains(e.target as Node)) dismiss();
    };
    document.addEventListener("pointerdown", outside);
    return () => {
      window.clearTimeout(timer.current);
      observer?.disconnect();
      document.removeEventListener("pointerdown", outside);
    };
  }, [path]);
  return (
    <nav
      className="nav"
      aria-label={t("nav.main")}
      ref={nav}
      onPointerLeave={() => {
        point(null);
        window.clearTimeout(timer.current);
        if (!nav.current?.contains(document.activeElement) || !document.activeElement?.matches(":focus-visible")) timer.current = window.setTimeout(dismiss, 130);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && expanded) {
          dismiss();
          toggle.current?.focus();
        }
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          dismiss();
          point(null);
        }
      }}
    >
      {NAV.map((item, i) => {
        const link = (
          <a
            href={lp(item.href)}
            key={item.key}
            data-target
            onFocus={(e) => {
              point(e.currentTarget);
              if (i > 0) dismiss();
            }}
            onPointerEnter={(e) => {
              point(e.currentTarget);
              if (i > 0) dismiss();
            }}
            aria-current={path === item.href || path.startsWith(item.href + "/") ? "page" : undefined}
          >
            {t("nav." + item.key)}
          </a>
        );
        if (i !== 0) return link;
        return (
          <div
            className="nav-engines"
            key={item.key}
            onPointerEnter={(e) => {
              window.clearTimeout(timer.current);
              if (e.pointerType === "mouse") timer.current = window.setTimeout(() => setExpanded(true), 160);
            }}
          >
            {link}
            <button
              type="button"
              ref={toggle}
              aria-expanded={expanded}
              aria-label={t("catalog.title")}
              aria-controls="inventory-menu"
              onClick={() => {
                window.clearTimeout(timer.current);
                setExpanded(!expanded);
              }}
            >
              <Chevron size={12} />
            </button>
            <div id="inventory-menu" className="nav-stock" inert={!expanded} data-open={expanded} onClick={dismiss}>
              {locations.map(([href, text], i) => (
                <a href={lp(href)} key={href} style={{ ["--i" as string]: i }}>
                  {text}
                  <Arrow size={18} />
                </a>
              ))}
            </div>
          </div>
        );
      })}
      <span className="nav-indicator" aria-hidden="true" />
    </nav>
  );
}
