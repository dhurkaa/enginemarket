"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const reduced = () => typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const CLOSE_MS = 240;

/**
 * Opens a native <dialog> as a modal with the house transition (app/motion.css, .dialog-anim):
 * focus is trapped by the browser, Escape and a click on the backdrop close it, the page behind stops
 * scrolling, and focus goes back to whatever opened it. Closing animates before the dialog is removed.
 *
 * The dialog stays mounted while closed, so a half-filled form inside it keeps its values.
 *
 *   const [ref, dialog] = useDialog();  <dialog ref={ref} className="dialog-anim">…  dialog.show(button)
 */
export function useDialog(opts: { onClose?: () => void } = {}) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const onClose = useRef(opts.onClose);
  useEffect(() => {
    onClose.current = opts.onClose;
  });

  const show = useCallback((from?: HTMLElement | null) => {
    const d = ref.current;
    if (!d || d.open) return;
    opener.current = from ?? (document.activeElement as HTMLElement | null);
    document.documentElement.style.overflow = "hidden";
    d.showModal();
    setOpen(true);
    // read layout once so the transition starts from the closed style, then switch to open (no frame wait)
    void d.offsetWidth;
    d.setAttribute("data-state", "open");
  }, []);

  const hide = useCallback(() => {
    const d = ref.current;
    if (!d || !d.open || d.getAttribute("data-state") === "closing") return;
    d.setAttribute("data-state", "closing");
    window.setTimeout(
      () => {
        d.close();
        d.removeAttribute("data-state");
      },
      reduced() ? 0 : CLOSE_MS,
    );
  }, []);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    // Escape: animate out instead of the browser's instant close
    const onCancel = (e: Event) => {
      e.preventDefault();
      hide();
    };
    const onClosed = () => {
      document.documentElement.style.overflow = "";
      setOpen(false);
      opener.current?.focus?.();
      onClose.current?.();
    };
    const onClick = (e: MouseEvent) => {
      if (e.target === d) hide();
    };
    d.addEventListener("cancel", onCancel);
    d.addEventListener("close", onClosed);
    d.addEventListener("click", onClick);
    return () => {
      d.removeEventListener("cancel", onCancel);
      d.removeEventListener("close", onClosed);
      d.removeEventListener("click", onClick);
      document.documentElement.style.overflow = "";
    };
  }, [hide]);

  // the ref stays apart from the state and actions, so reading open/show/hide in render is plain data
  return [ref, { open, show, hide }] as const;
}
