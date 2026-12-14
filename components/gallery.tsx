"use client";

import { useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { Expand } from "@/components/icons";
import { useDialog } from "@/components/use-dialog";
import { Filmstrip, PhotoArrows, PhotoLayers, type GalleryPhoto, type UnitData } from "@/components/gallery-photos";

export type { GalleryPhoto } from "@/components/gallery-photos";

const loadInspector = () => import("@/components/inspection-view");
const InspectionView = dynamic(loadInspector);

type Props = UnitData & { photos: GalleryPhoto[]; title: string; caption: string };

export function Gallery({ photos, title, caption, sku, rows }: Props) {
  const t = useTranslations("gallery");
  const [index, pick] = useState(0);
  const [boxRef, box] = useDialog();
  const touch = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const n = photos.length;
  if (n === 0) {
    return (
      <div className="gallery__main">
        <div className="stage stage--photo">
          <p className="gallery__none">{t("none")}</p>
        </div>
      </div>
    );
  }

  const go = (by: number) => pick((i) => (i + by + n) % n);
  const label = t("label", { title });
  const selection = { index, photos, pick };

  return (
    <div
      className="gallery"
      role="group"
      aria-label={label}
      onKeyDown={(event) => {
        if (box.open || event.altKey || event.ctrlKey || event.metaKey) return;
        const next = { ArrowLeft: (index + n - 1) % n, ArrowRight: (index + 1) % n, Home: 0, End: n - 1 }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        pick(next);
        const strip = (event.target as HTMLElement).closest(".gallery__thumbs");
        (strip?.children[next] as HTMLElement | undefined)?.focus({ preventScroll: true });
      }}
    >
      <div className="gallery__main">
        <div className="stage">
          <button
            type="button"
            className="stage__inspect"
            aria-label={t("expand")}
            aria-haspopup="dialog"
            onPointerEnter={loadInspector}
            onFocus={loadInspector}
            onTouchStart={(e) => {
              swiped.current = false;
              touch.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
            }}
            onTouchCancel={() => {
              touch.current = null;
            }}
            onTouchEnd={(e) => {
              const start = touch.current;
              touch.current = null;
              if (!start) return;
              const dx = e.changedTouches[0].clientX - start.x;
              const dy = e.changedTouches[0].clientY - start.y;
              swiped.current = Math.abs(dx) > 12 || Math.abs(dy) > 12;
              if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) go(dx < 0 ? 1 : -1);
            }}
            onClick={(e) => {
              if (!swiped.current || !e.detail) box.show(e.currentTarget);
              swiped.current = false;
            }}
          >
            <PhotoLayers photos={photos} index={index} />
            <span className="stage__btn stage__expand">
              <Expand size={20} />
              <span>{t("expand")}</span>
            </span>
          </button>
          {n > 1 && <PhotoArrows go={go} />}
        </div>
        <div className="gallery__caption">
          <span>{caption}</span>
          <span className="tnum" aria-live="polite">
            {t("counter", { n: index + 1, total: n })}
          </span>
        </div>
      </div>
      {n > 1 && <Filmstrip {...selection} />}
      <dialog ref={boxRef} className="lightbox dialog-anim" aria-label={label}>
        {box.open && <InspectionView {...selection} title={title} sku={sku} rows={rows} close={box.hide} />}
      </dialog>
    </div>
  );
}
