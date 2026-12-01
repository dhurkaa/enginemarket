"use client";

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

/**
 * Request a quote / Check compatibility on a listing. Both open a dialog with the real request form, the
 * listing already attached; the links underneath still lead to the contact form when scripts are off.
 * `buy` (a verified, orderable listing) puts Add to cart first.
 */
export function EngineActions({ engine, quoteHref, fitHref, buy }: { engine: Engine; quoteHref: string; fitHref: string; buy?: ReactNode }) {
  const t = useTranslations("pdp");
  const [quoteRef, quote] = useDialog();
  const [fitRef, fit] = useDialog();
  const anchor = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState(false);
  const inBrowser = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );

  // the phone bar is there whenever the main buttons are off screen (above or below), never twice at once
  useEffect(() => {
    const el = anchor.current;
    if (!el || !("IntersectionObserver" in window)) return;
    document.body.classList.add("has-buy-bar");
    const io = new IntersectionObserver(([e]) => setBar(!e.isIntersecting));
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
    // focus goes to the first field, not the close button
    document.querySelector<HTMLElement>(`#${form} form input:not([type=hidden]), #${form} form select`)?.focus();
  };

  return (
    <>
      <div className="pdp__actions" ref={anchor}>
        {buy}
        <a className={`btn ${buy ? "btn--outline" : "btn--red"} btn--block`} href={quoteHref} onClick={open(quote, "quote-dialog")} aria-haspopup="dialog">
          {t("quote")}
        </a>
        <a className="btn btn--outline btn--block" href={fitHref} onClick={open(fit, "fit-dialog")} aria-haspopup="dialog">
          {t("compatibility")}
        </a>
      </div>

      {/* in <body>, so no animated ancestor can become its containing block: fixed means fixed */}
      {inBrowser &&
        createPortal(
          <div className="buy-bar" data-show={bar} aria-hidden={!bar} inert={!bar}>
            <a className="btn btn--red" href={quoteHref} onClick={open(quote, "quote-dialog")}>
              {t("quote")}
            </a>
            <a className="btn btn--outline" href={fitHref} onClick={open(fit, "fit-dialog")}>
              {t("compatibility")}
            </a>
          </div>,
          document.body,
        )}

      <FormDialog id="quote-dialog" title={t("quoteTitle")} line={t("quoteLine", { engine: engine.label })} dialogRef={quoteRef} onClose={quote.hide}>
        <LeadForm kind="quote" idPrefix="qd" engine={engine} />
      </FormDialog>
      <FormDialog id="fit-dialog" title={t("fitTitle")} line={t("fitLine", { engine: engine.label })} dialogRef={fitRef} onClose={fit.hide}>
        <LeadForm kind="compatibility" idPrefix="fd" engine={engine} />
      </FormDialog>
    </>
  );
}
