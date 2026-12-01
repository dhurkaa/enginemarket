"use client";

import { useEffect } from "react";

/**
 * Submits the enclosing GET form when any matching control changes: the sort select and the filter
 * checkboxes. Without JavaScript the forms keep their own submit buttons, so nothing depends on this.
 */
export function AutoSubmit({ selector }: { selector: string }) {
  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLInputElement | HTMLSelectElement>(selector));
    const on = (e: Event) => (e.currentTarget as HTMLInputElement).form?.requestSubmit();
    els.forEach((el) => el.addEventListener("change", on));
    return () => els.forEach((el) => el.removeEventListener("change", on));
  }, [selector]);
  return null;
}
