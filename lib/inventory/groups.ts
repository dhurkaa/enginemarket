/**
 * How the catalogue groups its filters. Manufacturers fold into brand groups (Mercedes-AMG sits with
 * Mercedes-Benz), and listing kinds fold into the two product types a buyer thinks in: a whole engine, or
 * the parts of one.
 */
import { slugify } from "@/lib/format";
import type { Facets, ListingKind } from "./types";

export const TYPE_GROUPS = {
  assembly: ["complete_engine"],
  components: ["long_block", "short_block", "cylinder_head", "crankshaft", "components"],
} as const satisfies Record<string, readonly ListingKind[]>;
export type TypeKey = keyof typeof TYPE_GROUPS;
export const TYPE_KEYS = Object.keys(TYPE_GROUPS) as TypeKey[];

const BRAND_LABEL: Record<string, string> = { bmw: "BMW / BMW Group", "mercedes-benz": "Mercedes-Benz" };

export function brandKey(manufacturer: string): string {
  if (/^bmw\b/i.test(manufacturer)) return "bmw";
  if (/^mercedes/i.test(manufacturer)) return "mercedes-benz";
  return slugify(manufacturer);
}

export interface BrandGroup {
  key: string;
  label: string;
  makes: string[];
  count: number;
}

export function brandGroups(makes: Facets["makes"]): BrandGroup[] {
  const groups = new Map<string, BrandGroup>();
  for (const m of makes) {
    const key = brandKey(m.value);
    const g = groups.get(key) ?? { key, label: BRAND_LABEL[key] ?? m.value, makes: [], count: 0 };
    g.makes.push(m.value);
    g.count += m.count;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export function typeCounts(kinds: Facets["kinds"]): Record<TypeKey, number> {
  const out = { assembly: 0, components: 0 } as Record<TypeKey, number>;
  for (const k of kinds) {
    const key = TYPE_KEYS.find((t) => (TYPE_GROUPS[t] as readonly ListingKind[]).includes(k.value));
    if (key) out[key] += k.count;
  }
  return out;
}

/** Query values arrive as a string, a list or nothing. */
export const many = (v: string | string[] | undefined): string[] => (Array.isArray(v) ? v : v ? [v] : []).map((s) => s.trim()).filter(Boolean);
