import { useEffect, useRef, useState } from "react";
import Image, { getImageProps } from "next/image";
import { useTranslations } from "next-intl";
import { Arrow, ArrowLeft } from "@/components/icons";
import type { Photo } from "@/lib/inventory/types";

export type GalleryPhoto = Pick<Photo, "url" | "alt" | "width" | "height" | "role"> & {
  cut: { url: string } | null;
};

export type GallerySelection = { photos: GalleryPhoto[]; index: number; pick: (index: number) => void };
export type UnitData = { sku: string; rows: { label: string; value: string; note?: string | null; data?: boolean }[] };

function thumbnail(url: string) {
  return `url("${getImageProps({ src: url, alt: "", width: 56, height: 48 }).props.src}")`;
}

export function Filmstrip({ photos, index, pick }: GallerySelection) {
  const t = useTranslations("gallery");
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = strip.current;
    const active = row?.children[index] as HTMLButtonElement | undefined;
    if (!row || !active) return;
    // Keep just the strip in motion. scrollIntoView would also move the page behind a dialog.
    if (active.offsetLeft < row.scrollLeft || active.offsetLeft + active.clientWidth > row.scrollLeft + row.clientWidth) {
      row.scrollLeft = active.offsetLeft - (row.clientWidth - active.offsetWidth) / 2;
    }
  }, [index]);

  return (
    <div className="gallery__thumbs" ref={strip} style={{ ["--photos" as string]: photos.length }}>
      {photos.map((photo, k) => (
        <button key={photo.url} type="button" aria-label={t("show", { n: k + 1, total: photos.length })} aria-current={index === k} onClick={() => pick(k)}>
          <span style={{ backgroundImage: thumbnail(photo.url) }} />
        </button>
      ))}
    </div>
  );
}

export function PhotoArrows({ go }: { go: (by: number) => void }) {
  const t = useTranslations("gallery");
  return (
    <>
      <button className="stage__btn stage__prev" type="button" aria-label={t("prev")} onClick={() => go(-1)}>
        <ArrowLeft size={21} />
      </button>
      <button className="stage__btn stage__next" type="button" aria-label={t("next")} onClick={() => go(1)}>
        <Arrow size={21} className="" />
      </button>
    </>
  );
}

// The outgoing frame stays mounted until the next image is decoded. Both layers share a
// stable key so the browser keeps the incoming image when it becomes the resting frame.
export function PhotoLayers({ photos, index, original = false }: Omit<GallerySelection, "pick"> & { original?: boolean }) {
  const t = useTranslations("gallery");
  const [shown, setShown] = useState(index);
  const [loaded, setLoaded] = useState<number | null>(null);
  const [error, setError] = useState<number | null>(null);
  const changing = index !== shown;
  const fading = changing && index === loaded;

  useEffect(() => {
    if (!fading) return;
    // Fallback when animations are disabled or interrupted before animationend.
    const timer = window.setTimeout(() => setShown(index), 420);
    return () => window.clearTimeout(timer);
  }, [fading, index]);

  return (
    <span className="photographs" data-loading={changing && !fading && error !== index}>
      {(changing ? [shown, index] : [shown]).map((k) => {
        const photo = photos[k];
        const cut = !original && photo.cut;
        const incoming = k !== shown;
        return (
          <span
            key={photo.url}
            className={`photo-layer${incoming ? " photo-layer--next" : ""}`}
            data-cut={!!cut}
            data-loaded={k === loaded}
            aria-hidden={k !== index}
            onAnimationEnd={() => {
              if (incoming) setShown(k);
            }}
            style={original ? { backgroundImage: thumbnail(photo.url) } : undefined}
          >
            <Image
              src={cut ? cut.url : photo.url}
              alt={photo.alt}
              fill
              draggable={false}
              preload={!original && k === 0}
              sizes={original ? "1920px" : "(max-width: 980px) 96vw, (max-width: 1450px) 52vw, 768px"}
              quality={original ? 88 : 75}
              onLoad={() => {
                if (incoming) setLoaded(k);
                setError((previous) => (previous === k ? null : previous));
              }}
              onError={() => setError(k)}
            />
          </span>
        );
      })}
      {error === index && <span className="gallery__none">{t("none")}</span>}
      {changing && !fading && error !== index && <span className="stage__bar" aria-hidden="true" />}
    </span>
  );
}
