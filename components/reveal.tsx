"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * Once-only scroll reveals for [data-reveal] elements (styles in app/motion.css).
 *
 * Nothing is hidden by the server or by CSS alone. When this runs, everything already on screen is marked
 * shown at once (no flash, no animation), and only what lies below the fold is hidden and observed. If
 * scripts fail, IntersectionObserver is missing or the visitor prefers reduced motion, the page is simply
 * static and complete. Elements that enter together (a row of cards) are staggered by 60 ms each.
 */
export function Reveal() {
  const path = usePathname();

  useEffect(() => {
    const root = document.documentElement;
    if (!("IntersectionObserver" in window) || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      root.classList.remove("reveal-armed");
      return;
    }

    const io = new IntersectionObserver(
      (entries) => {
        const entering = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top || a.boundingClientRect.left - b.boundingClientRect.left);
        entering.forEach((e, k) => {
          const el = e.target as HTMLElement;
          io.unobserve(el);
          if (!el.style.getPropertyValue("--i")) el.style.transitionDelay = `${Math.min(k, 6) * 60}ms`;
          el.setAttribute("data-shown", "anim");
          // the delay belongs to the entrance only; hover transitions afterwards start at once
          window.setTimeout(() => (el.style.transitionDelay = ""), 1400);
        });
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.06 },
    );

    const arm = (els: Iterable<HTMLElement>) => {
      const fold = window.innerHeight;
      for (const el of els) {
        if (el.hasAttribute("data-shown")) continue;
        const r = el.getBoundingClientRect();
        if (r.top < fold * 0.94 && r.bottom > 0) el.setAttribute("data-shown", "instant");
        else io.observe(el);
      }
    };

    arm(document.querySelectorAll<HTMLElement>("[data-reveal]"));
    root.classList.add("reveal-armed");

    // content replaced in place (filters, sorting) is revealed the same way
    const mo = new MutationObserver((records) => {
      const added: HTMLElement[] = [];
      for (const r of records)
        r.addedNodes.forEach((n) => {
          if (!(n instanceof HTMLElement)) return;
          if (n.matches("[data-reveal]")) added.push(n);
          n.querySelectorAll<HTMLElement>("[data-reveal]").forEach((c) => added.push(c));
        });
      if (added.length) arm(added);
    });
    mo.observe(document.body, { childList: true, subtree: true });

    const onPrint = () => document.querySelectorAll("[data-reveal]").forEach((el) => el.setAttribute("data-shown", "instant"));
    window.addEventListener("beforeprint", onPrint);
    return () => {
      io.disconnect();
      mo.disconnect();
      window.removeEventListener("beforeprint", onPrint);
    };
  }, [path]);

  return null;
}
