"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { Logo } from "@/components/brand";
import { Close, Menu, Search } from "@/components/icons";
import { useDialog } from "@/components/use-dialog";

export const NAV = [
  { href: "/engines", key: "engines" },
  { href: "/sourcing", key: "sourcing" },
  { href: "/workshops", key: "workshops" },
  { href: "/standards", key: "standards" },
  { href: "/delivery", key: "delivery" },
  { href: "/about", key: "about" },
  { href: "/contact", key: "contact" },
] as const;

/** Engine ids in the cart cookie (lib/cart.ts writes it; it holds ids only, so the page can read it). */
const noSubscribe = () => () => {};
function readCartCount(): number {
  const m = document.cookie.match(/(?:^|; )em_cart=([^;]*)/);
  return m ? decodeURIComponent(m[1]).split(",").filter(Boolean).length : 0;
}

export function SiteHeader() {
  const t = useTranslations("nav");
  const path = usePathname();
  const header = useRef<HTMLElement>(null);
  const sentinel = useRef<HTMLSpanElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const [menuRef, menu] = useDialog();
  const hideMenu = menu.hide;

  // read from the cookie in the browser, so cached and static pages still show the right count
  const cartCount = useSyncExternalStore(noSubscribe, readCartCount, () => 0);

  // the header firms up once the page has moved: an observer on a 1 px marker, not a scroll listener
  useEffect(() => {
    const s = sentinel.current;
    if (!s || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(([e]) => setScrolled(!e.isIntersecting));
    io.observe(s);
    return () => io.disconnect();
  }, []);

  // a navigation (including the back button) closes the menu
  useEffect(() => {
    hideMenu();
  }, [path, hideMenu]);

  const current = (href: string) => (path === href || path.startsWith(`${href}/`) ? "page" : undefined);
  const cartLabel = t("cart", { count: cartCount });

  return (
    <>
      <span ref={sentinel} aria-hidden="true" style={{ position: "absolute", top: 0, left: 0, width: 1, height: 1 }} />
      <header ref={header} className="site-header" data-scrolled={scrolled}>
        <div className="wrap site-header__row">
          <Logo label={t("home")} />
          <nav className="nav" aria-label={t("main")}>
            {NAV.map((n) => (
              <a key={n.href} href={n.href} aria-current={current(n.href)}>
                {t(n.key)}
              </a>
            ))}
          </nav>
          <div className="header-actions">
            <a className="icon-btn" href="/engines#search" aria-label={t("search")}>
              <Search size={22} />
            </a>
            {cartCount > 0 && (
              <a className="icon-btn cart-btn" href="/cart" aria-label={cartLabel} aria-current={current("/cart")}>
                <CartIcon />
                <span className="cart-btn__count tnum" aria-hidden="true">
                  {cartCount}
                </span>
              </a>
            )}
            <a className="btn btn--red btn--sm header-cta" href="/contact?type=quote">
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
                <a key={n.href} href={n.href} aria-current={current(n.href)} style={{ ["--i" as string]: i }}>
                  {t(n.key)}
                  <span aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
                </a>
              ))}
              {cartCount > 0 && (
                <a href="/cart" aria-current={current("/cart")} style={{ ["--i" as string]: NAV.length }}>
                  {cartLabel}
                  <span aria-hidden="true">{String(cartCount).padStart(2, "0")}</span>
                </a>
              )}
            </nav>
            <div className="menu-sheet__cta" style={{ marginTop: 28, ["--i" as string]: NAV.length + 1 }}>
              <a className="btn btn--red btn--block" href="/contact?type=quote">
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
