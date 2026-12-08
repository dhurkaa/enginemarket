"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { SearchHit } from "@/lib/admin/overview";

export interface Command {
  label: string;
  href: string;
  hint?: string;
}

type Row = { group: string; label: string; detail?: string; href: string };

const noSubscribe = () => () => {};
const KIND: Record<SearchHit["kind"], string> = { listing: "Listings", order: "Orders", enquiry: "Enquiries" };

/**
 * Jump anywhere: Ctrl K (⌘ K on a Mac). Pages and actions filter as you type; from two characters it also
 * searches listings, orders and enquiries the signed-in person may read.
 */
export function CommandPalette({ commands }: { commands: Command[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ q: string; rows: SearchHit[]; failed: boolean }>({ q: "", rows: [], failed: false });
  const [active, setActive] = useState(0);
  const mac = useSyncExternalStore(
    noSubscribe,
    () => /Mac|iPhone|iPad/.test(navigator.platform),
    () => false,
  );

  const open = () => {
    const d = dialog.current;
    if (!d || d.open) return;
    setQ("");
    setActive(0);
    d.showModal();
    input.current?.focus();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (dialog.current?.open) dialog.current.close();
        else open();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const term = q.trim();
  useEffect(() => {
    if (term.length < 2) return;
    let live = true;
    const timer = window.setTimeout(() => {
      fetch(`/admin/search?q=${encodeURIComponent(term)}`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((d: { hits: SearchHit[] }) => live && setHits({ q: term, rows: d.hits, failed: false }))
        .catch(() => live && setHits({ q: term, rows: [], failed: true }));
    }, 160);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [term]);

  const rows = useMemo<Row[]>(() => {
    const t = term.toLowerCase();
    const pages = commands.filter((c) => !t || c.label.toLowerCase().includes(t)).map((c) => ({ group: "Go to", label: c.label, detail: c.hint, href: c.href }));
    const found = term.length >= 2 && hits.q === term ? hits.rows.map((h) => ({ group: KIND[h.kind], label: h.title, detail: h.detail, href: h.href })) : [];
    return [...found, ...pages];
  }, [commands, hits, term]);
  const searching = term.length >= 2 && hits.q !== term;
  const current = Math.min(active, Math.max(0, rows.length - 1));

  const go = (href: string) => {
    dialog.current?.close();
    window.location.assign(href);
  };

  return (
    <>
      <button type="button" className="palette-trigger" onClick={open} aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K">
        <span>Search…</span>
        <kbd>{mac ? "⌘ K" : "Ctrl K"}</kbd>
      </button>
      <dialog
        ref={dialog}
        className="palette"
        aria-label="Search and commands"
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <div className="palette__panel">
          <input
            ref={input}
            className="palette__input"
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={rows.length ? `palette-opt-${current}` : undefined}
            aria-label="Search listings, orders and enquiries, or type a page name"
            placeholder="Engine code, order reference, customer, or a page"
            autoComplete="off"
            spellCheck={false}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive(Math.min(current + 1, rows.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive(Math.max(current - 1, 0));
              } else if (e.key === "Enter" && rows[current]) {
                e.preventDefault();
                go(rows[current].href);
              }
            }}
          />
          <ul id="palette-list" className="palette__list" role="listbox" aria-label="Results">
            {rows.map((r, i) => (
              <li key={`${r.group}-${r.href}-${r.label}`} className="palette__row">
                {(i === 0 || rows[i - 1].group !== r.group) && <p className="palette__group">{r.group}</p>}
                <a id={`palette-opt-${i}`} role="option" aria-selected={i === current} href={r.href} onMouseEnter={() => setActive(i)}>
                  <span>{r.label}</span>
                  {r.detail && <small>{r.detail}</small>}
                </a>
              </li>
            ))}
          </ul>
          <p className="palette__foot" role="status">
            {hits.failed && hits.q === term
              ? "Search is not available right now. Pages still work."
              : searching
                ? "Searching…"
                : rows.length === 0
                  ? `Nothing matches “${term}”.`
                  : "↑ ↓ to move · Enter to open · Esc to close"}
          </p>
        </div>
      </dialog>
    </>
  );
}
