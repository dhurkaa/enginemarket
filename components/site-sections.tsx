import { useLinker } from "@/i18n/link";
import type { ReactNode } from "react";
import { Chevron } from "@/components/icons";

/** A numbered sequence: how a service works, in the order it happens. A band by default. */
export function Steps({ id, title, intro, steps, band = true }: { id: string; title: string; intro?: string; steps: { title: string; text: string }[]; band?: boolean }) {
  return (
    <section className={`steps${band ? " band" : ""}`} aria-labelledby={id}>
      <div className="wrap steps__grid">
        <div className="steps__intro" data-reveal>
          <h2 id={id} className="display display--sm">
            {title}
          </h2>
          {intro && <p className="lead">{intro}</p>}
        </div>
        <ol className="steps__list">
          {steps.map((s, i) => (
            <li key={s.title} data-reveal>
              <span className="steps__n data" aria-hidden="true">
                {String(i + 1).padStart(2, "0")}
              </span>
              <h3 className="steps__title">{s.title}</h3>
              <p className="steps__text">{s.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** A short list of plain facts or tools in two columns, divided by hairlines (not cards). */
export function FactGrid({ id, title, intro, items, children }: { id: string; title: string; intro?: string; items: { title: string; text: string }[]; children?: ReactNode }) {
  return (
    <section className="factgrid" aria-labelledby={id}>
      <div className="wrap">
        <div className="factgrid__head" data-reveal>
          <h2 id={id} className="display display--sm">
            {title}
          </h2>
          {intro && <p className="lead">{intro}</p>}
        </div>
        <ul className="factgrid__list">
          {items.map((it) => (
            <li key={it.title} data-reveal>
              <h3>{it.title}</h3>
              <p>{it.text}</p>
            </li>
          ))}
        </ul>
        {children}
      </div>
    </section>
  );
}

/** Where to go next: the neighbouring services, as rows. */
export function NextLinks({ id, title, items }: { id: string; title: string; items: { href: string; title: string; text: string; cta: string }[] }) {
  const lp = useLinker();
  return (
    <section className="nextlinks" aria-labelledby={id}>
      <div className="wrap">
        <h2 id={id} className="h2" data-reveal>
          {title}
        </h2>
        <ul className="services__list">
          {items.map((it, i) => (
            <li key={it.href} data-reveal>
              <a href={lp(it.href)}>
                <span className="services__n data" aria-hidden="true">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="services__title">{it.title}</span>
                <span className="services__line">{it.text}</span>
                <span className="link-red">
                  {it.cta}
                  <Chevron size={11} />
                </span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
