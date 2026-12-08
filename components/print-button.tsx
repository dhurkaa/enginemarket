"use client";

import { Printer } from "@/components/icons";

/** Prints the page; the print stylesheet turns an engine page into a one-column specification sheet. */
export function PrintButton({ label }: { label: string }) {
  return (
    <button type="button" className="tool-btn tool-btn--text" onClick={() => window.print()}>
      <Printer size={18} />
      <span>{label}</span>
    </button>
  );
}
