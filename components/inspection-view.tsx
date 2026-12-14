import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Close, Info, Plus } from "@/components/icons";
import { Filmstrip, PhotoArrows, PhotoLayers, type GallerySelection, type UnitData } from "@/components/gallery-photos";

type Point = { x: number; y: number };
type View = Point & { scale: number };
type Props = GallerySelection & UnitData & { title: string; close: () => void };

const origin: View = { scale: 1, x: 0, y: 0 };
const clamp = (v: number, max: number) => Math.max(-max, Math.min(max, v));
const midpoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const point = (event: React.PointerEvent) => ({ x: event.clientX, y: event.clientY });

export default function InspectionView({ photos, index, pick, title, sku, rows, close }: Props) {
  const t = useTranslations("gallery");
  const unit = useTranslations("pdp");
  const [showSpecs, setShowSpecs] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const frame = useRef<HTMLButtonElement>(null);
  const zoomControl = useRef<HTMLButtonElement>(null);
  const view = useRef(origin);
  const pointers = useRef(new Map<number, Point>());
  const start = useRef<Point | null>(null);
  const dragged = useRef(false);
  const photo = photos[index];
  const n = photos.length;
  const identification = photos.findIndex((p) => p.role === "identification");

  // Panning only moves the photograph. React handles the discrete switch into and out of zoom.
  const draw = useCallback(
    (next: View, immediate = false) => {
      const element = frame.current;
      if (!element) return;
      const { width, height } = element.getBoundingClientRect();
      const ratio = photo.width && photo.height ? photo.width / photo.height : width / height;
      const scale = Math.max(1, Math.min(next.scale, 4));
      // Bound panning by the actual object-fit:contain photograph, not its letterboxed frame.
      const x = clamp(next.x, Math.max(0, (Math.min(width, height * ratio) * scale - width) / 2));
      const y = clamp(next.y, Math.max(0, (Math.min(height, width / ratio) * scale - height) / 2));
      element.dataset.direct = String(immediate);
      element.style.setProperty("--pose", `translate3d(${x}px, ${y}px, 0) scale(${scale})`);
      const isZoomed = scale > 1;
      if (isZoomed !== view.current.scale > 1) setZoomed(isZoomed);
      view.current = { x, y, scale };
    },
    [photo],
  );

  useEffect(() => {
    zoomControl.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const element = frame.current;
    if (!element || !("ResizeObserver" in window)) return;
    const observer = new ResizeObserver(() => draw(view.current, true));
    observer.observe(element);
    return () => observer.disconnect();
  }, [draw]);

  const select = (k: number) => {
    pointers.current.clear();
    draw(origin, true);
    pick(k);
  };
  const go = (by: number) => select((index + by + n) % n);

  // Preserve the point under the finger while scaling, even when both fingers move.
  function magnify(scale: number, from?: Point, to = from, immediate = false) {
    const r = frame.current?.getBoundingClientRect();
    if (!r) return;
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const old = view.current;
    const factor = Math.max(1, Math.min(scale, 4)) / old.scale;
    draw(
      {
        scale,
        x: (to?.x ?? cx) - cx + (cx + old.x - (from?.x ?? cx)) * factor,
        y: (to?.y ?? cy) - cy + (cy + old.y - (from?.y ?? cy)) * factor,
      },
      immediate,
    );
  }

  function onKey(event: React.KeyboardEvent) {
    if (event.metaKey || event.altKey || event.ctrlKey || (event.target as HTMLElement).closest(".inspection__data")) return;
    const pose = view.current;
    const move = (x: number, y: number) => draw({ ...pose, x: pose.x + x, y: pose.y + y });
    switch (event.key) {
      case "ArrowRight":
        if (zoomed) move(-80, 0);
        else go(1);
        break;
      case "ArrowLeft":
        if (zoomed) move(80, 0);
        else go(-1);
        break;
      case "ArrowUp":
        if (!zoomed) return;
        move(0, 80);
        break;
      case "ArrowDown":
        if (!zoomed) return;
        move(0, -80);
        break;
      case "PageUp":
        go(-1);
        break;
      case "PageDown":
        go(1);
        break;
      case "Home":
        select(0);
        break;
      case "End":
        select(n - 1);
        break;
      case "+":
      case "=":
        magnify(pose.scale + 0.5);
        break;
      case "-":
        magnify(pose.scale - 0.5);
        break;
      case "0":
        draw(origin);
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  function onMove(event: React.PointerEvent<HTMLButtonElement>) {
    const active = pointers.current;
    const previous = active.get(event.pointerId);
    if (!previous) return;
    const next = point(event);
    const [a, b] = active.values();
    active.set(event.pointerId, next);
    if (b) {
      const [c, d] = active.values();
      magnify((view.current.scale * distance(c, d)) / Math.max(1, distance(a, b)), midpoint(a, b), midpoint(c, d), true);
    } else if (start.current && distance(start.current, next) > 5) {
      dragged.current = true;
    }
    if (!b && dragged.current && view.current.scale > 1) {
      const pose = view.current;
      draw({ ...pose, x: pose.x + next.x - previous.x, y: pose.y + next.y - previous.y }, true);
    }
  }

  function onRelease(event: React.PointerEvent<HTMLButtonElement>) {
    if (!pointers.current.delete(event.pointerId) || pointers.current.size || !start.current) return;
    const dx = event.clientX - start.current.x;
    const dy = event.clientY - start.current.y;
    if (!zoomed && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      dragged.current = true;
      go(dx < 0 ? 1 : -1);
    }
  }

  return (
    <div className="inspection" onKeyDown={onKey}>
      <div className="lightbox__bar">
        <span className="tnum" aria-live="polite">
          {title} · {t("counter", { n: index + 1, total: n })}
        </span>
        {n > 1 && <p className="inspection__keys">{zoomed ? t("panKeys") : t("browseKeys")}</p>}
        <div className="inspection__tools">
          <button
            ref={zoomControl}
            className="icon-btn lightbox__zoom"
            type="button"
            aria-pressed={zoomed}
            aria-label={zoomed ? t("zoomOut") : t("zoomIn")}
            onClick={() => (zoomed ? draw(origin) : magnify(2.2))}
          >
            {zoomed ? <span aria-hidden="true">−</span> : <Plus size={20} />}
            <span className="inspection__label">{zoomed ? t("zoomOut") : t("zoomIn")}</span>
          </button>
          <button
            className="icon-btn"
            type="button"
            aria-label={unit("thisUnit")}
            aria-controls="inspection-data"
            aria-expanded={showSpecs}
            onClick={() => setShowSpecs(!showSpecs)}
          >
            <Info size={20} />
            <span className="inspection__label">{unit("thisUnit")}</span>
          </button>
          <button className="icon-btn" type="button" aria-label={t("close")} onClick={close}>
            <Close size={23} />
          </button>
        </div>
      </div>
      <div className="inspection__body">
        <button
          type="button"
          ref={frame}
          className="lightbox__frame"
          data-zoom={zoomed}
          aria-label={photo.alt || t("show", { n: index + 1, total: n })}
          aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown PageUp PageDown = - 0"
          onPointerDown={(event) => {
            const active = pointers.current;
            if (event.button !== 0 || active.size === 2) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            start.current = active.size ? null : point(event);
            dragged.current = !!active.size;
            active.set(event.pointerId, point(event));
          }}
          onPointerMove={onMove}
          onPointerUp={onRelease}
          onLostPointerCapture={(event) => pointers.current.delete(event.pointerId)}
          onClick={(event) => {
            if (dragged.current && event.detail) return;
            if (zoomed) draw(origin);
            else magnify(2.2, event.detail ? { x: event.clientX, y: event.clientY } : undefined);
          }}
          onWheel={(event) => {
            if (event.ctrlKey || event.metaKey || !event.deltaY) return;
            magnify(view.current.scale * Math.exp(-event.deltaY * 0.002), { x: event.clientX, y: event.clientY }, undefined, true);
          }}
        >
          <PhotoLayers photos={photos} index={index} original />
        </button>
        <div id="inspection-data" hidden={!showSpecs} className="inspection__data" tabIndex={0} role="region" aria-label={unit("thisUnit")}>
          <h2>{unit("thisUnit")}</h2>
          <p className="data">
            {unit("sku")} {sku}
          </p>
          {identification >= 0 && (
            <button
              type="button"
              className="inspection__identify"
              onClick={() => {
                select(identification);
                setShowSpecs(false);
                zoomControl.current?.focus({ preventScroll: true });
              }}
            >
              {t("markings")}
            </button>
          )}
          <dl>
            {rows.map((row) => (
              <div key={row.label}>
                <dt>{row.label}</dt>
                <dd className={row.data ? "data" : undefined}>
                  {row.value}
                  {row.note && <small className="spec__note">{row.note}</small>}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      {n > 1 && (
        <div className="inspection__foot">
          {!showSpecs && <p className="inspection__touch">{zoomed ? t("panTouch") : t("browseTouch")}</p>}
          <PhotoArrows go={go} />
          <Filmstrip photos={photos} index={index} pick={select} />
        </div>
      )}
    </div>
  );
}
