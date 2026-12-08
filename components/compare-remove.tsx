"use client";

import { Close } from "@/components/icons";
import { remove } from "@/lib/shortlist";

/** Takes a listing out of the comparison: out of the browser's list and out of this page's address. */
export function CompareRemove({ id, href, label }: { id: string; href: string; label: string }) {
  return (
    <a
      className="compare__remove"
      href={href}
      aria-label={label}
      onClick={() => {
        remove("compare", id);
      }}
    >
      <Close size={16} />
    </a>
  );
}
