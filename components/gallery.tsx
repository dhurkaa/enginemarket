"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { ArrowLeft, Arrow, Close, Expand } from "@/components/icons";
import { useDialog } from "@/components/use-dialog";

export type GalleryPhoto = {
  url: string;
  alt: string;
  /** The same photograph without its white backdrop, for the dark stage (lib/cutouts.ts). */
  cut: { url: string } | null;
};

/**
 * Thumbnails, one large photograph on a dark stage, and a full-screen view of the original photograph.
 *
 * Changing photo crossfades: the new photo is laid over the old one and fades in only once it has loaded
 * (about 220 ms), so the stage is never empty; a thin bar shows when a photo takes longer. Arrow keys,
 * swipe and the thumbnails move between photos. Full screen shows the uncropped original, and a click (or
 * the zoom button) magnifies it where you point, for reading stampings and labels.
 */
export function Gallery({ photos, title, caption }: { photos: GalleryPhoto[]; title: string; caption: string }) {
  const t = useTranslations("gallery");
  const n = photos.length;
  const [i, setI] = useState(0);
  const [shown, setShown] = useState(0);
  const [loaded, setLoaded] = useState(true);
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const [boxRef, box] = useDialog({ onClose: () => setZoom(null) });

  const pick = useCallback(
    (k: number) => {
      setZoom(null);
      if (k === i) return;
      // going back to the photo already on the stage needs no load
      setLoaded(k === shown);
      setI(k);
    },
    [i, shown],
  );
  const go = useCallback((d: number) => pick((i + d + n) % n), [pick, i, n]);

  // when a fade cannot report its end (animations off), settle anyway
  useEffect(() => {
    if (!loaded || i === shown) return;
    const id = window.setTimeout(() => setShown(i), 400);
    return () => window.clearTimeout(id);
  }, [loaded, i, shown]);

  useEffect(() => {
    document.getElementById(`thumb-${i}`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [i]);

  // arrow keys while the full-screen view is open
  useEffect(() => {
    if (!box.open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [box.open, go]);

  const onTouchStart = (e: React.TouchEvent) => {
    touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const s = touch.current;
    touch.current = null;
    if (!s || zoom) return;
    const dx = e.changedTouches[0].clientX - s.x;
    const dy = e.changedTouches[0].clientY - s.y;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) go(dx < 0 ? 1 : -1);
  };

  if (n === 0) {
    return (
      <div className="gallery__main">
        <div className="stage stage--photo">
          <p className="gallery__none">{t("none")}</p>
        </div>
      </div>
    );
  }

  const base = photos[shown];
  const next = photos[i];
  const counter = t("counter", { n: i + 1, total: n });
  const stageImg = (p: GalleryPhoto) => p.cut?.url ?? p.url;
  const zoomAt = (e: React.MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 };
  };

  return (
    <div className="gallery" role="group" aria-roledescription="carousel" aria-label={t("label", { title })}>
      <div className="gallery__thumbs">
        {photos.map((ph, k) => (
          <button key={ph.url} id={`thumb-${k}`} type="button" aria-label={t("show", { n: k + 1, total: n })} aria-current={k === i} onClick={() => pick(k)}>
            <Image src={ph.url} alt="" fill sizes="76px" />
          </button>
        ))}
      </div>

      <div className="gallery__main">
        <div
          className={`stage ${next.cut ? "stage--cut" : "stage--photo"}`}
          data-loading={!loaded}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") go(1);
            if (e.key === "ArrowLeft") go(-1);
          }}
        >
          <div className="photo-layer" aria-hidden={i !== shown}>
            <Image src={stageImg(base)} alt={i === shown ? base.alt : ""} fill preload={shown === 0} sizes="(max-width: 980px) 100vw, 680px" />
          </div>
          {i !== shown && (
            <div
              key={next.url}
              className="photo-layer photo-layer--next"
              data-loaded={loaded}
              onAnimationEnd={() => setShown(i)}
            >
              <Image src={stageImg(next)} alt={next.alt} fill sizes="(max-width: 980px) 100vw, 680px" onLoad={() => setLoaded(true)} />
            </div>
          )}
          <span className="stage__bar" aria-hidden="true" />
          {n > 1 && (
            <>
              <button className="stage__btn stage__prev" type="button" aria-label={t("prev")} onClick={() => go(-1)}>
                <ArrowLeft size={18} />
              </button>
              <button className="stage__btn stage__next" type="button" aria-label={t("next")} onClick={() => go(1)}>
                <Arrow size={18} className="" />
              </button>
            </>
          )}
          <button className="stage__btn stage__expand" type="button" aria-label={t("expand")} onClick={(e) => box.show(e.currentTarget)}>
            <Expand size={18} />
          </button>
        </div>
        <div className="gallery__caption">
          <span>{caption}</span>
          <span className="tnum" aria-live="polite">
            {counter}
          </span>
        </div>
      </div>

      <dialog ref={boxRef} className="lightbox dialog-anim" aria-label={t("label", { title })}>
        <div className="lightbox__bar">
          <span className="tnum">
            {title} · {counter}
          </span>
          <span style={{ display: "flex", gap: 6 }}>
            <button className="icon-btn lightbox__zoom" type="button" aria-pressed={zoom != null} onClick={() => setZoom((z) => (z ? null : { x: 50, y: 50 }))}>
              {zoom ? t("zoomOut") : t("zoomIn")}
            </button>
            <button className="icon-btn" type="button" aria-label={t("close")} onClick={box.hide}>
              <Close size={22} />
            </button>
          </span>
        </div>
        <div
          className="lightbox__frame"
          data-zoom={zoom != null}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
          // read the pointer during the event: React runs state updaters later, when currentTarget is gone
          onClick={(e) => {
            const at = zoomAt(e);
            setZoom((z) => (z ? null : at));
          }}
          onMouseMove={(e) => {
            if (zoom) setZoom(zoomAt(e));
          }}
        >
          <Image
            key={next.url}
            src={next.url}
            alt={next.alt}
            fill
            sizes="100vw"
            quality={88}
            style={zoom ? { transform: "scale(2.2)", transformOrigin: `${zoom.x}% ${zoom.y}%` } : undefined}
          />
        </div>
        {n > 1 && (
          <>
            <button className="stage__btn stage__prev" type="button" aria-label={t("prev")} onClick={() => go(-1)}>
              <ArrowLeft size={18} />
            </button>
            <button className="stage__btn stage__next" type="button" aria-label={t("next")} onClick={() => go(1)}>
              <Arrow size={18} className="" />
            </button>
          </>
        )}
      </dialog>
    </div>
  );
}
