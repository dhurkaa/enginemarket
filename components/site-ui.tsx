import { useLinker } from "@/i18n/link";
import Image from "next/image";
import type { ReactNode } from "react";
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

export function Crumbs({ label, items }: { label: string; items: { href?: string; label: string }[] }) {
  const lp = useLinker();
  return (
    <nav aria-label={label}>
      <ol className="crumbs">
        {items.map((it, i) => (
          <li key={i}>{it.href ? <a href={lp(it.href)}>{it.label}</a> : <span aria-current="page">{it.label}</span>}</li>
        ))}
      </ol>
    </nav>
  );
}
