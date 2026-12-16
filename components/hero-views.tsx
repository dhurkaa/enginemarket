"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Arrow, ArrowLeft } from "./icons";

type View = { src: string; alt: string };
type Props = { views: View[]; href: string; label: string; name: string; detail: string; price?: string | null };
const number = (n: number) => String(n).padStart(2, "0");

export function HeroViews({ views, href, label, name, detail, price }: Props) {
  const t = useTranslations("gallery");
  const [current, setCurrent] = useState(0);
  const [requested, setRequested] = useState(0);
  const stage = useRef<HTMLAnchorElement>(null);
  const touch = useRef<[number, number] | null>(null);
  const step = (by: number) => setRequested((n) => (n + by + views.length) % views.length);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const motion = matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
    function track(e: PointerEvent) {
      if (!motion.matches || !el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--pan-x", ((e.clientX - r.left) / r.width - 0.5) * 14 + "px");
      el.style.setProperty("--pan-y", ((e.clientY - r.top) / r.height - 0.5) * 10 + "px");
    }
    function reset() {
      el?.style.removeProperty("--pan-x");
      el?.style.removeProperty("--pan-y");
    }
    el.addEventListener("pointermove", track);
    el.addEventListener("pointerleave", reset);
    return () => {
      el.removeEventListener("pointermove", track);
      el.removeEventListener("pointerleave", reset);
    };
  }, []);

  return (
    <>
      <a
        ref={stage}
        className="home-hero__stage"
        data-engine-link
        href={href}
        aria-label={name}
        onTouchStart={(e) => {
          const p = e.touches[0];
          touch.current = e.touches.length === 1 ? [p.clientX, p.clientY] : null;
        }}
        onTouchCancel={() => {
          touch.current = null;
        }}
        onTouchEnd={(e) => {
          if (!touch.current) return;
          const dx = e.changedTouches[0].clientX - touch.current[0];
          const dy = e.changedTouches[0].clientY - touch.current[1];
          if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
          touch.current = null;
        }}
      >
        <span className="hero-lens" data-engine-photo>
          <span className="hero-lens__move">
            {/* The previous frame remains painted until its successor has decoded. */}
            {[current, ...(requested === current ? [] : [requested])].map((n) => (
              <Image
                key={views[n].src}
                fill
                src={views[n].src}
                alt={views[n].alt}
                draggable={false}
                className={n === current ? "hero-frame" : "hero-pending"}
                sizes="(max-width: 700px) 96vw, (max-width: 1470px) 54vw, 800px"
                preload={n === 0 && current === 0}
                loading={n === 0 && current === 0 ? undefined : "eager"}
                onLoad={() => {
                  if (n === requested) setCurrent(n);
                }}
                onError={() => {
                  if (n === requested) setRequested(current);
                }}
              />
            ))}
          </span>
        </span>
      </a>
      <div className="view-caption">
        <a className="featured-tag" href={href}>
          <small>{label}</small>
          <strong>{name}</strong>
          {detail && <span>{detail}</span>}
          {price && <span className="data featured-tag__price">{price}</span>}
        </a>
        {views.length > 1 && (
          <div className="view-switch">
            <span aria-live="polite" aria-atomic="true" className="data">
              {number(current + 1)} <span>/ {number(views.length)}</span>
            </span>
            <button type="button" aria-label={t("prev")} onClick={() => step(-1)}>
              <ArrowLeft size={22} />
            </button>
            <button type="button" aria-label={t("next")} onClick={() => step(1)}>
              <Arrow size={22} />
            </button>
          </div>
        )}
      </div>
    </>
  );
}
