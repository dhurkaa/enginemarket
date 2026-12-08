export const normaliseCode = (s) =>
  String(s ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");

export function slugify(s) {
  return String(s)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function engineSlug(e) {
  return [slugify(e.code), slugify(e.manufacturer), e.id].filter(Boolean).join("-");
}

export const searchCodes = (e) => [e.code, ...(e.aliases ?? [])].map(normaliseCode).filter(Boolean).join(" ");
