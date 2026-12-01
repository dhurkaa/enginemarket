/** Pure string helpers for engine codes and URLs. No Node imports: safe in the browser too. */

/** Engine codes are typed as stamped: case, dots, spaces and dashes are ignored. */
export const normaliseCode = (s) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

export function slugify(s) {
  return String(s)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** `/engines/b58b30b-bmw-em-0001`: code and maker for search, the id last so an old slug still resolves. */
export function engineSlug(e) {
  return [slugify(e.code), slugify(e.manufacturer), e.id].filter(Boolean).join("-");
}

export const searchCodes = (e) => [e.code, ...(e.aliases ?? [])].map(normaliseCode).filter(Boolean).join(" ");
