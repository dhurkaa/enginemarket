"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** Keep the photo opposite the text crossing the reading line. The mobile, reduced-motion
 * and no-script layouts keep each photo next to its text in the document instead. */
export function ProfileSequence({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !("IntersectionObserver" in window)) return;
    const groups = [...el.querySelectorAll<HTMLElement>(".profile")];
    const media = matchMedia("(min-width: 900px) and (min-height: 640px) and (prefers-reduced-motion: no-preference)");
    let observer: IntersectionObserver | undefined;
    function select(item: HTMLElement) {
      groups.forEach((group) => group.toggleAttribute("data-current", group === item));
    }
    function observe() {
      if (!el) return;
      observer?.disconnect();
      el.toggleAttribute("data-pinned", media.matches);
      if (!media.matches) return;
      const line = Math.round(window.innerHeight * 0.53);
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const parent = entry.target.parentElement;
            if (parent && entry.isIntersecting) select(parent);
          }
        },
        { rootMargin: "-" + line + "px 0px -" + (window.innerHeight - line - 2) + "px 0px" },
      );
      select(groups.find((group) => group.lastElementChild!.getBoundingClientRect().bottom >= line) ?? groups[groups.length - 1]);
      groups.forEach((group) => observer?.observe(group.lastElementChild!));
    }
    observe();
    media.addEventListener("change", observe);
    window.addEventListener("resize", observe);
    return () => {
      observer?.disconnect();
      media.removeEventListener("change", observe);
      window.removeEventListener("resize", observe);
    };
  }, []);
  return (
    <div ref={ref} className="profile-scroll">
      {children}
    </div>
  );
}
