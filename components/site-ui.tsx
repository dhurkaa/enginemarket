import Image from "next/image";
import type { ReactNode } from "react";
import { cutoutFor } from "@/lib/cutouts";
import { displayCode, enginePath, splitFamily } from "@/lib/format";
import type { PublicEngine } from "@/lib/inventory/types";
import { Chevron, Crate, Diamond, Hatch, Target } from "@/components/icons";

export type Glyph = "target" | "diamond" | "crate" | "hatch";

const delay = (ms: number) => ({ ["--d" as string]: `${ms}ms` });

export function Tile({ glyph }: { glyph: Glyph }) {
  const Icon = { target: Target, diamond: Diamond, crate: Crate, hatch: Hatch }[glyph];
  return (
    <span className="tile" aria-hidden="true">
      <Icon />
    </span>
  );
}

/**
 * A row of short facts with an icon tile each, divided by hairlines. With `entrance` the items join the
 * hero's timed entrance (they are on screen at load); without it they reveal once on scroll.
 */
export function Strip({ title, items, entrance }: { title: string; items: { glyph: Glyph; h: string; p: string }[]; entrance?: number }) {
  return (
    <section className={`strip${entrance != null ? " seq" : ""}`} aria-label={title}>
      <ul className="wrap strip__row" style={{ ["--cols" as string]: items.length }}>
        {items.map((it, i) => (
          <li
            key={it.h}
            className="strip__item"
            {...(entrance != null ? { "data-seq": "", style: delay(entrance + i * 60) } : { "data-reveal": "" })}
          >
            <Tile glyph={it.glyph} />
            <h3>{it.h}</h3>
            <p>{it.p}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The inner-page hero: copy on the left over the dark ground, one of the client's photographs on the
 * right fading into the ground, with a caption naming what it shows. The copy enters in sequence; the
 * photograph is there from the first paint and only settles.
 */
export function PhotoHero({
  id,
  eyebrow,
  title,
  lead,
  photo,
  caption,
  tone = "dim",
  position = "center",
  children,
}: {
  id: string;
  eyebrow: string;
  title: string;
  lead: string;
  photo: { url: string; alt: string };
  caption: string;
  tone?: "mono" | "dim";
  position?: string;
  children?: ReactNode;
}) {
  return (
    <section className="photo-hero seq" data-tone={tone} aria-labelledby={id}>
      <div className="photo-hero__media">
        <Image className="settle settle--soft" src={photo.url} alt={photo.alt} fill preload sizes="(max-width: 860px) 100vw, 62vw" style={{ objectPosition: position }} />
      </div>
      <div className="wrap photo-hero__inner">
        <p className="eyebrow" data-seq style={delay(100)}>
          {eyebrow}
        </p>
        <h1 id={id} className="display display--md" data-seq style={delay(180)}>
          {title}
        </h1>
        <p className="lead" data-seq style={delay(300)}>
          {lead}
        </p>
        {children && (
          <div data-seq style={delay(420)}>
            {children}
          </div>
        )}
      </div>
      <p className="photo-caption" data-seq="fade" style={delay(600)}>
        {caption}
      </p>
    </section>
  );
}

/** One catalogue card. The code is the link; the whole card is its hit area. */
export function EngineCard({
  e,
  kindLabel,
  familyLabel,
  viewLabel,
  noPhotoLabel,
  priceLabel,
  eager = false,
}: {
  e: PublicEngine;
  kindLabel: string | null;
  familyLabel: (series: string) => string;
  viewLabel: string;
  noPhotoLabel: string;
  /** Shown only for a verified price (lib/inventory/rules.ts verifiedPrice). */
  priceLabel?: string | null;
  eager?: boolean;
}) {
  const photo = e.photos[0];
  const cut = photo ? cutoutFor(photo.url) : null;
  const { series } = splitFamily(e.family);
  return (
    <article className="card">
      <div className={`card__media${photo && !cut ? " card__media--photo" : ""}`}>
        {photo ? (
          <Image
            src={cut?.url ?? photo.url}
            alt={photo.alt}
            fill
            loading={eager ? "eager" : "lazy"}
            sizes="(max-width: 540px) 100vw, (max-width: 1180px) 50vw, 340px"
          />
        ) : (
          <span className="card__noimg">{noPhotoLabel}</span>
        )}
        {kindLabel && <span className="card__kind">{kindLabel}</span>}
      </div>
      <div className="card__body">
        <p className="card__maker">{e.manufacturer}</p>
        <h3 className="card__code">
          <a href={enginePath(e)}>{displayCode(e.code)}</a>
        </h3>
        {series && <p className="card__family">{familyLabel(series)}</p>}
        <div className="card__foot">
          <span className="link-red" aria-hidden="true">
            {viewLabel}
            <Chevron size={11} />
          </span>
          {priceLabel && <span className="card__price tnum">{priceLabel}</span>}
        </div>
      </div>
    </article>
  );
}

export function Crumbs({ label, items }: { label: string; items: { href?: string; label: string }[] }) {
  return (
    <nav aria-label={label}>
      <ol className="crumbs">
        {items.map((it, i) => (
          <li key={i}>{it.href ? <a href={it.href}>{it.label}</a> : <span aria-current="page">{it.label}</span>}</li>
        ))}
      </ol>
    </nav>
  );
}
