"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const reduced = () => typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const CLOSE_MS = 240;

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

  return [ref, { open, show, hide }] as const;
}
