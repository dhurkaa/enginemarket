"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Ticks or clears every checkbox of one name in the form it stands in, and says how many are ticked. Without
 * scripts the rows can still be ticked one by one. A box with some rows ticked shows the "partly" state.
 */
export function SelectAll({ name, label }: { name: string; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [count, setCount] = useState(0);

  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    const boxes = () => Array.from(form.querySelectorAll<HTMLInputElement>(`input[type="checkbox"][name="${name}"]`));
    const sync = () => {
      const all = boxes();
      const ticked = all.filter((b) => b.checked).length;
      setCount(ticked);
      if (ref.current) {
        ref.current.checked = all.length > 0 && ticked === all.length;
        ref.current.indeterminate = ticked > 0 && ticked < all.length;
      }
    };
    const onChange = (e: Event) => {
      if (e.target === ref.current) boxes().forEach((b) => (b.checked = ref.current!.checked));
      sync();
    };
    form.addEventListener("change", onChange);
    sync();
    return () => form.removeEventListener("change", onChange);
  }, [name]);

  return (
    <label className="check bulk-bar__all">
      <input ref={ref} type="checkbox" />
      <span>
        {label}
        <span className="muted tnum" aria-live="polite">
          {count > 0 ? ` · ${count} ticked` : ""}
        </span>
      </span>
    </label>
  );
}
