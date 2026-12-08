"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

export function Reveal() {
  const path = usePathname();

  useEffect(() => {
    const root = document.documentElement;
    // Effects run once the page is interactive: tests (and CSS, if ever needed) can wait for this.
    root.dataset.ready = "1";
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
