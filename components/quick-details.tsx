import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useLinker } from "@/i18n/link";
import { Arrow, ArrowLeft } from "@/components/icons";
import { PhotoLayers } from "@/components/gallery-photos";
import { CardFacts } from "@/components/card-facts";
import { ShortlistButtons } from "@/components/shortlist-buttons";
import type { QuickListing } from "@/components/quick-view";

export default function QuickDetails({ item, views }: QuickListing) {
  const t = useTranslations();
  const lp = useLinker();
  const [index, pick] = useState(0);
  const originals = views?.length ? views : item.photo ? [{ url: item.photo.src, alt: item.photo.alt, role: "view" as const }] : [];
  const photos = originals.map((photo, i) => ({ ...photo, width: null, height: null, cut: i === 0 && item.photo?.cut ? { url: item.photo.src } : null }));
  const count = photos.length;
  const go = (by: number) => pick((i) => (i + by + count) % count);
  useEffect(() => {
    if (count < 2) return;
    const navigate = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        pick((i) => (i + (event.key === "ArrowLeft" ? -1 : 1) + count) % count);
      }
    };
    document.addEventListener("keydown", navigate);
    return () => document.removeEventListener("keydown", navigate);
  }, [count]);
  return (
    <div className="quick-view__content">
      <div className="quick-view__photo">{count ? <PhotoLayers photos={photos} index={index} /> : <span>{t("catalog.noPhoto")}</span>}</div>
      {count > 1 && (
        <div className="quick-view__controls">
          <button type="button" className="icon-btn" aria-label={t("gallery.prev")} onClick={() => go(-1)}>
            <ArrowLeft size={20} />
          </button>
          <span className="data" aria-live="polite">
            {t("gallery.counter", { n: index + 1, total: count })}
          </span>
          <button type="button" className="icon-btn" aria-label={t("gallery.next")} onClick={() => go(1)}>
            <Arrow size={20} />
          </button>
        </div>
      )}
      <div className="quick-view__body">
        <p>
          {item.maker}
          {item.kind && " · " + t("kind." + item.kind)}
        </p>
        <h2 className="data">{item.code}</h2>
        {item.series && (
          <p className="muted">
            {t("catalog.family", { family: item.series })}
            {item.detail && " · " + item.detail}
          </p>
        )}
        <CardFacts s={item} />
        <a className="btn btn--red btn--block" href={lp(item.href)}>
          {t("shortlist.openListing")} <Arrow size={20} />
        </a>
        <ShortlistButtons item={{ id: item.id, label: item.label }} labelled />
      </div>
    </div>
  );
}
