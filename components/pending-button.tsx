"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * The submit button of a plain form (one the browser posts itself: add to cart, pay, cancel). Between the
 * press and the next page it says what is happening and takes no second press, so a slow connection cannot
 * add a unit twice or start two payments. Without scripts it is an ordinary submit button.
 */
export function PendingButton({
  className,
  pending: pendingLabel,
  children,
  ...rest
}: { className?: string; pending: string; children: ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const ref = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    const onSubmit = (e: SubmitEvent) => {
      if (e.defaultPrevented) return;
      // Only the button that was pressed changes, and only it guards its form.
      if (e.submitter && e.submitter !== ref.current) return;
      if (form.dataset.sent === "1") {
        e.preventDefault();
        return;
      }
      form.dataset.sent = "1";
      setPending(true);
    };
    // Coming back with the browser's Back button restores the page as it was left: make it usable again.
    const onShow = () => {
      delete form.dataset.sent;
      setPending(false);
    };
    form.addEventListener("submit", onSubmit);
    window.addEventListener("pageshow", onShow);
    return () => {
      form.removeEventListener("submit", onSubmit);
      window.removeEventListener("pageshow", onShow);
    };
  }, []);

  return (
    <button ref={ref} type="submit" className={className} aria-disabled={pending || undefined} data-pending={pending || undefined} {...rest}>
      {pending ? (
        <>
          <span className="spinner" aria-hidden="true" />
          {pendingLabel}
        </>
      ) : (
        children
      )}
    </button>
  );
}
