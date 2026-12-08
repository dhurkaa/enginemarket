import Image from "next/image";
import type { ReactNode } from "react";
import { cutoutFor } from "@/lib/cutouts";
import { displayCode, enginePath, splitFamily } from "@/lib/format";
import type { PublicEngine } from "@/lib/inventory/types";
const delay = (ms: number) => ({ ["--d" as string]: `${ms}ms` });

export function PhotoHero({
  id,
  title,
  lead,
  photo,
  caption,
  tone = "dim",
  position = "center",
  children,
}: {
  id: string;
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
        <h1 id={id} className="display display--md" data-seq style={delay(120)}>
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

export function EngineCard({
  e,
  kindLabel,
  familyLabel,
  noPhotoLabel,
  priceLabel,
  eager = false,
}: {
  e: PublicEngine;
  kindLabel: string | null;
  familyLabel: (series: string) => string;
  noPhotoLabel: string;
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
        {priceLabel && (
          <div className="card__foot">
            <span className="card__price tnum">{priceLabel}</span>
          </div>
        )}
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
