"use client";

import { useLinker } from "@/i18n/link";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Close } from "@/components/icons";
import { LeadForm } from "@/components/lead-forms";
import { useDialog } from "@/components/use-dialog";

type Engine = { id: string; label: string };

const noSubscribe = () => () => {};

function FormDialog({
  id,
  title,
  line,
  dialogRef,
  onClose,
  children,
}: {
  id: string;
  title: string;
  line: string;
  dialogRef: React.RefObject<HTMLDialogElement | null>;
  onClose: () => void;
  children: ReactNode;
}) {
  const t = useTranslations("pdp");
  return (
    <dialog id={id} ref={dialogRef} className="modal dialog-anim" aria-labelledby={`${id}-h`}>
      <div className="modal__panel">
        <div className="modal__head">
          <div>
            <h2 id={`${id}-h`}>{title}</h2>
            <p>{line}</p>
          </div>
          <button type="button" className="icon-btn" aria-label={t("closeForm")} onClick={onClose}>
            <Close size={22} />
          </button>
        </div>
        <div className="modal__body">{children}</div>
      </div>
    </dialog>
  );
}

export function EngineActions({
  engine,
  summary,
  quoteHref,
  fitHref,
  askHref,
  buy,
}: {
  engine: Engine;
  summary?: string;
  quoteHref: string;
  fitHref: string;
  askHref: string;
  buy?: ReactNode;
}) {
  const lp = useLinker();
  const t = useTranslations("pdp");
  const [quoteRef, quote] = useDialog();
  const [fitRef, fit] = useDialog();
  const [askRef, ask] = useDialog();
  const anchor = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState(false);
  const inBrowser = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );

  useEffect(() => {
    const el = anchor.current;
    if (!el || !("IntersectionObserver" in window)) return;
    document.body.classList.add("has-buy-bar");
    // A sliver of the offer is not enough to reach either action on a phone.
    const threshold = 0.95;
    const io = new IntersectionObserver(([entry]) => setBar(entry.intersectionRatio < threshold), { threshold });
    io.observe(el);
    return () => {
      io.disconnect();
      document.body.classList.remove("has-buy-bar");
    };
  }, []);

  const open = (d: ReturnType<typeof useDialog>[1], form: string) => (e: React.MouseEvent<HTMLElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    d.show(e.currentTarget);
    document.querySelector<HTMLElement>(`#${form} form input:not([type=hidden]), #${form} form select`)?.focus();
  };

  return (
    <>
      <div className="pdp__actions" ref={anchor}>
        {buy}
        <a className={`btn ${buy ? "btn--outline" : "btn--red"} btn--block`} href={lp(quoteHref)} onClick={open(quote, "quote-dialog")} aria-haspopup="dialog">
          {t("quote")}
        </a>
        <a className="btn btn--outline btn--block" href={lp(fitHref)} onClick={open(fit, "fit-dialog")} aria-haspopup="dialog">
          {t("compatibility")}
        </a>
        <a className="btn btn--outline btn--block" href={lp(askHref)} onClick={open(ask, "ask-dialog")} aria-haspopup="dialog">
          {t("ask")}
        </a>
      </div>

      {inBrowser &&
        createPortal(
          <aside className="buy-bar" aria-label={t("barLabel")} data-show={bar} aria-hidden={!bar} inert={!bar}>
            {/* Which engine the buttons are about: shown where there is room for it. */}
            <p className="buy-bar__what">
              <span className="data">{engine.label}</span>
              {summary && <span>{summary}</span>}
            </p>
            <a className="btn btn--red" href={lp(quoteHref)} onClick={open(quote, "quote-dialog")}>
              {t("quote")}
            </a>
            <a className="btn btn--outline" href={lp(fitHref)} onClick={open(fit, "fit-dialog")}>
              {t("compatibility")}
            </a>
          </aside>,
          document.body,
        )}

      <FormDialog id="quote-dialog" title={t("quoteTitle")} line={t("quoteLine", { engine: engine.label })} dialogRef={quoteRef} onClose={quote.hide}>
        <LeadForm kind="quote" idPrefix="qd" engine={engine} />
      </FormDialog>
      <FormDialog id="fit-dialog" title={t("fitTitle")} line={t("fitLine", { engine: engine.label })} dialogRef={fitRef} onClose={fit.hide}>
        <LeadForm kind="compatibility" idPrefix="fd" engine={engine} />
      </FormDialog>
      <FormDialog id="ask-dialog" title={t("askTitle")} line={t("askLine", { engine: engine.label })} dialogRef={askRef} onClose={ask.hide}>
        <LeadForm kind="question" idPrefix="ad" engine={engine} />
      </FormDialog>
    </>
  );
}
