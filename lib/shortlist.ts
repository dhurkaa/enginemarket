"use client";

// Saved engines, the comparison list and recently viewed listings. They live in the visitor's browser
// (localStorage): no account, nothing stored on the server, and only listing ids are ever sent back, to
// fetch what those listings look like now.
import { useSyncExternalStore } from "react";
import { COMPARE_MAX } from "@/lib/shortlist-limits";

export interface ShortItem {
  id: string;
  /** "BMW B58B30B": enough to name the listing in the compare tray without a request. */
  label: string;
}

export type ListName = "saved" | "compare" | "recent";

export { COMPARE_MAX };
const LIMIT: Record<ListName, number> = { saved: 40, compare: COMPARE_MAX, recent: 8 };
const KEY = (n: ListName) => `em.${n}`;
const EVENT = "em:shortlist";
const EMPTY: ShortItem[] = [];

const cache: Partial<Record<ListName, { raw: string | null; items: ShortItem[] }>> = {};

function read(name: ListName): ShortItem[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY(name));
  } catch {
    return EMPTY; // storage blocked: the lists simply stay empty
  }
  const hit = cache[name];
  if (hit && hit.raw === raw) return hit.items;
  let items: ShortItem[] = EMPTY;
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        items = parsed
          .filter((x): x is ShortItem => typeof x?.id === "string" && /^em-\d{4,9}$/.test(x.id) && typeof x.label === "string")
          .map((x) => ({ id: x.id, label: x.label.slice(0, 60) }))
          .slice(0, LIMIT[name]);
      }
    } catch {
      items = EMPTY;
    }
  }
  cache[name] = { raw, items };
  return items;
}

function write(name: ListName, items: ShortItem[]) {
  try {
    window.localStorage.setItem(KEY(name), JSON.stringify(items.slice(0, LIMIT[name])));
  } catch {
    return;
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function useList(name: ListName): ShortItem[] {
  return useSyncExternalStore(
    subscribe,
    () => read(name),
    () => EMPTY,
  );
}

export const has = (items: ShortItem[], id: string) => items.some((x) => x.id === id);

/** Adds or removes. Returns "full" when the comparison already holds three. */
export function toggle(name: ListName, item: ShortItem): "added" | "removed" | "full" {
  const items = read(name);
  if (has(items, item.id)) {
    write(
      name,
      items.filter((x) => x.id !== item.id),
    );
    return "removed";
  }
  if (name === "compare" && items.length >= COMPARE_MAX) return "full";
  write(name, [item, ...items]);
  return "added";
}

export function remove(name: ListName, id: string) {
  write(
    name,
    read(name).filter((x) => x.id !== id),
  );
}

export function clear(name: ListName) {
  write(name, []);
}

/** Moves a listing to the front of "recently viewed". */
export function recordView(item: ShortItem) {
  const items = read("recent");
  if (items[0]?.id === item.id) return;
  write("recent", [item, ...items.filter((x) => x.id !== item.id)]);
}

export const compareHref = (items: ShortItem[]) => `/compare?ids=${items.map((x) => x.id).join(",")}`;
