export function normaliseCode(s: string): string;
export function slugify(s: string): string;
export function engineSlug(e: { code: string; manufacturer: string; id: string }): string;
export function searchCodes(e: { code: string; aliases?: string[] }): string;
