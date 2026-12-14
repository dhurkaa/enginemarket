"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { Close, Expand } from "@/components/icons";
import { useDialog } from "@/components/use-dialog";
import type { Photo } from "@/lib/inventory/types";
import type { EngineSummary } from "@/lib/inventory/summary";

export type QuickListing = { item: EngineSummary; views?: Pick<Photo, "url" | "alt" | "role">[] };
type Inspect = (listing: QuickListing, opener: HTMLButtonElement) => void;
const OpenView = createContext<Inspect | null>(null);
const load = () => import("@/components/quick-details");
const Details = dynamic(load);

/** One dialog for all listings. The trigger stays within its own card and receives focus on return. */
export function QuickViewProvider({ children }: { children: ReactNode }) {
  const [listing, choose] = useState<QuickListing | null>(null);
  const [ref, dialog] = useDialog({ onClose: () => choose(null) });
  const t = useTranslations();

  return (
    <OpenView.Provider
      value={(next, opener) => {
        choose(next);
        dialog.show(opener);
      }}
    >
      {children}
      <dialog ref={ref} className="quick-view dialog-anim" aria-label={listing ? listing.item.label : t("catalog.quick")}>
        <div className="quick-view__sheet">
          <div className="quick-view__head">
            <span className="label">{t("catalog.quick")}</span>
            <button type="button" className="icon-btn" aria-label={t("gallery.close")} onClick={dialog.hide}>
              <Close size={24} />
            </button>
          </div>
          {listing && <Details {...listing} />}
        </div>
      </dialog>
    </OpenView.Provider>
  );
}

export function QuickViewButton(listing: QuickListing) {
  const open = useContext(OpenView);
  const t = useTranslations("catalog");
  if (!open) return null;
  return (
    <button
      className="tool-btn card__quick"
      type="button"
      aria-label={t("quick") + " · " + listing.item.label}
      aria-haspopup="dialog"
      title={t("quick")}
      onFocus={load}
      onPointerEnter={load}
      onClick={(event) => open(listing, event.currentTarget)}
    >
      <Expand size={18} />
    </button>
  );
}
