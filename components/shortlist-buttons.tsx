"use client";

import { useTranslations } from "next-intl";
import { Bookmark, Compare } from "@/components/icons";
import { COMPARE_MAX, has, toggle, useList, type ShortItem } from "@/lib/shortlist";

/** Save and compare, on a card or an engine page. `labelled` shows the words beside the icons. */
export function ShortlistButtons({ item, labelled = false, children }: { item: ShortItem; labelled?: boolean; children?: React.ReactNode }) {
  const t = useTranslations("shortlist");
  const saved = has(useList("saved"), item.id);
  const compare = useList("compare");
  const comparing = has(compare, item.id);
  const full = !comparing && compare.length >= COMPARE_MAX;
  return (
    <div className={`shortlist-btns${labelled ? " shortlist-btns--labelled" : ""}`}>
      {children}
      <button
        type="button"
        className="tool-btn"
        aria-pressed={saved}
        title={saved ? t("savedShort") : t("saveShort")}
        aria-label={labelled ? undefined : saved ? t("unsave", { label: item.label }) : t("save", { label: item.label })}
        onClick={() => toggle("saved", item)}
      >
        <Bookmark size={18} filled={saved} />
        {labelled && <span>{saved ? t("savedShort") : t("saveShort")}</span>}
      </button>
      <button
        type="button"
        className="tool-btn"
        aria-pressed={comparing}
        aria-disabled={full || undefined}
        title={full ? t("compareFull", { max: COMPARE_MAX }) : comparing ? t("comparingShort") : t("compareShort")}
        aria-label={labelled ? undefined : full ? t("compareFull", { max: COMPARE_MAX }) : comparing ? t("uncompare", { label: item.label }) : t("compare", { label: item.label })}
        onClick={() => {
          if (!full) toggle("compare", item);
        }}
      >
        <Compare size={18} />
        {labelled && <span>{comparing ? t("comparingShort") : full ? t("compareFullShort") : t("compareShort")}</span>}
      </button>
    </div>
  );
}
