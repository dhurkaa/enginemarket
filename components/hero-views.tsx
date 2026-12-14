"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Arrow, ArrowLeft } from "./icons";

type View = { src: string; alt: string };
type Props = { views: View[]; href: string; label: string; name: string; detail: string };
const number = (n: number) => String(n).padStart(2, "0");

export function HeroViews({ views, href, label, name, detail }: Props) {
  const t = useTranslations("gallery");
  const [current, setCurrent] = useState(0);
  const [requested, setRequested] = useState(0);
  const stage = useRef<HTMLAnchorElement>(null);
  const touch = useRef<[number, number] | null>(null);
  const step = (by: number) => setRequested((n) => (n + by + views.length) % views.length);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const motion = matchMedia("(prefers-reduced-motion: no-preference)");
    if (!motion.matches) return;
    let disposed = false;
    let cleanup: (() => void) | undefined;
    const image = el.querySelector("img");
    // Start only on a decoded photograph. A slow import must never replay the entrance over an interaction.
    const started = performance.now();
    void Promise.all([import("gsap"), image?.decode()])
      .then(([{ gsap }]) => {
        if (disposed || !motion.matches || performance.now() - started > 1200 || !image?.isConnected || el.getBoundingClientRect().bottom <= 0) return;
        const mm = gsap.matchMedia();
        mm.add("(prefers-reduced-motion: no-preference)", () => {
          const mobile = window.innerWidth <= 760;
          gsap.from(el.querySelector(".hero-lens"), {
            x: mobile ? 6 : 20,
            scale: mobile ? 1.015 : 1.045,
            opacity: 0.8,
            duration: mobile ? 0.55 : 0.92,
            ease: "power3.out",
            clearProps: "opacity,transform",
          });
        });
        cleanup = () => mm.revert();
      })
      .catch(() => {
        /* Leave the server-rendered image intact. */
      });
    return () => {
      disposed = true;
      cleanup?.();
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
                data-switched={n !== 0 || undefined}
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
