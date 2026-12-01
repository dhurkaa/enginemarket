import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { site } from "@/config/site";
import { getFacets, queryPublicStock } from "@/lib/inventory/repo";
import { brandGroups, many, TYPE_GROUPS, TYPE_KEYS, typeCounts, type TypeKey } from "@/lib/inventory/groups";
import { SORT_KEYS, type ListingKind, type SortKey } from "@/lib/inventory/types";
import { formatEur } from "@/lib/format";
import { JsonLd, breadcrumbLd } from "@/components/json-ld";
import { Close } from "@/components/icons";
import { EngineCard } from "@/components/site-ui";
import { Finder } from "@/components/finder";
import { CatalogFilters, CatalogProvider, LiveLink, ResultsRegion, SortControl } from "@/components/catalog-live";

export const dynamic = "force-dynamic";

type Params = Record<string, string | string[] | undefined>;
type Props = { searchParams: Promise<Params> };

function readQuery(p: Params) {
  const one = (k: string) => many(p[k])[0] ?? "";
  const sort = one("sort") as SortKey;
  const page = Number(one("page"));
  return {
    q: one("q").slice(0, 80),
    brands: many(p.brand).slice(0, 12),
    types: many(p.type).filter((t): t is TypeKey => TYPE_KEYS.includes(t as TypeKey)),
    sort: SORT_KEYS.includes(sort) ? sort : ("relevance" as SortKey),
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}
type Query = ReturnType<typeof readQuery>;

function toHref(q: Query, next: Partial<Query> = {}) {
  const v = { ...q, page: 1, ...next };
  const out = new URLSearchParams();
  if (v.q) out.set("q", v.q);
  v.brands.forEach((b) => out.append("brand", b));
  v.types.forEach((t) => out.append("type", t));
  if (v.sort !== "relevance") out.set("sort", v.sort);
  if (v.page > 1) out.set("page", String(v.page));
  const s = out.toString();
  return s ? `/engines?${s}` : "/engines";
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const t = await getTranslations("catalog");
  const q = readQuery(await searchParams);
  const title = q.q ? t("titleSearch", { q: q.q }) : t("title");
  const filtered = Boolean(q.q || q.brands.length || q.types.length || q.page > 1);
  return {
    title,
    description: t("description"),
    alternates: { canonical: "/engines" },
    robots: filtered ? { index: false, follow: true } : undefined,
    openGraph: { title, description: t("description"), url: "/engines" },
  };
}

export default async function CatalogPage({ searchParams }: Props) {
  const t = await getTranslations("catalog");
  const tk = await getTranslations("kind");
  const q = readQuery(await searchParams);
  const facets = await getFacets();
  const brands = brandGroups(facets.makes);
  const types = typeCounts(facets.kinds);

  const makes = brands.filter((b) => q.brands.includes(b.key)).flatMap((b) => b.makes);
  const kinds = q.types.flatMap((k) => [...TYPE_GROUPS[k]] as ListingKind[]);
  const page = await queryPublicStock({
    q: q.q || undefined,
    // a brand that no longer exists matches nothing rather than everything
    makes: q.brands.length ? (makes.length ? makes : ["—"]) : undefined,
    kinds: kinds.length ? kinds : undefined,
    sort: q.sort,
    page: q.page,
  });

  const sorts = SORT_KEYS.filter((s) => facets.hasPrices || !s.startsWith("price"));
  const typeLabel = (k: TypeKey) => (k === "assembly" ? t("assemblies") : t("components"));
  const active = [
    ...(q.q ? [{ label: t("searchChip", { q: q.q }), href: toHref(q, { q: "" }) }] : []),
    ...q.brands.map((b) => ({ label: brands.find((g) => g.key === b)?.label ?? b, href: toHref(q, { brands: q.brands.filter((x) => x !== b) }) })),
    ...q.types.map((k) => ({ label: typeLabel(k), href: toHref(q, { types: q.types.filter((x) => x !== k) }) })),
  ];

  return (
    <main>
      <JsonLd data={breadcrumbLd(site.url, [{ name: "Home", path: "/" }, { name: t("title"), path: "/engines" }])} />
      <div className="wrap">
        <header className="page-head seq">
          <p className="eyebrow" data-seq style={{ ["--d" as string]: "80ms" }}>
            {t("eyebrow")}
          </p>
          <h1 className="display display--md" data-seq style={{ ["--d" as string]: "140ms" }}>
            {t("h1")}
          </h1>
          <p className="lead" data-seq style={{ ["--d" as string]: "240ms" }}>
            {t("lead")}
          </p>
          <div id="search" data-seq style={{ ["--d" as string]: "320ms", marginTop: 10, maxWidth: 710 }}>
            <Finder id="catalog-q" variant="dark" defaultValue={q.q} keep={{ brand: q.brands, type: q.types }} />
          </div>
        </header>

        <CatalogProvider>
          <div className="catalog">
            <CatalogFilters
              total={page.total}
              brandOptions={brands.map((b) => ({ value: b.key, label: b.label }))}
              typeOptions={TYPE_KEYS.filter((k) => types[k] > 0 || q.types.includes(k)).map((k) => ({ value: k, label: typeLabel(k) }))}
            />

            <ResultsRegion labelledBy="results-h">
              <div className="results-bar">
                <p id="results-h" role="status" className="tnum">
                  {t("results", { count: page.total })}
                </p>
                <SortControl value={q.sort} options={sorts.map((s) => ({ value: s, label: t(`sorts.${s}`) }))} />
              </div>

              {active.length > 0 && (
                <ul className="active-filters">
                  {active.map((a) => (
                    <li key={a.href}>
                      <LiveLink href={a.href} aria-label={t("remove", { label: a.label })}>
                        {a.label}
                        <Close size={14} />
                      </LiveLink>
                    </li>
                  ))}
                </ul>
              )}

              {page.items.length === 0 ? (
                <div className="empty">
                  <h2 className="h3">{t("emptyTitle")}</h2>
                  <p className="muted">{t("emptyLine")}</p>
                  <div className="btn-row">
                    <LiveLink className="btn btn--outline btn--sm" href="/engines">
                      {t("emptyReset")}
                    </LiveLink>
                    <a className="btn btn--red btn--sm" href={`/sourcing${q.q ? `?code=${encodeURIComponent(q.q)}` : ""}`}>
                      {t("emptySourcing")}
                    </a>
                  </div>
                </div>
              ) : (
                <ul className="cards">
                  {page.items.map((e, i) => (
                    <li key={e.id} style={{ display: "grid" }} data-reveal>
                      <EngineCard
                        e={e}
                        kindLabel={e.listingKind.value ? tk(e.listingKind.value) : null}
                        familyLabel={(series) => t("family", { family: series })}
                        viewLabel={t("viewDetails")}
                        noPhotoLabel={t("noPhoto")}
                        priceLabel={e.price ? formatEur(e.price.amountEur) : null}
                        eager={i < 3}
                      />
                    </li>
                  ))}
                </ul>
              )}

              {page.pages > 1 && (
                <nav className="pager" aria-label={t("page", { page: page.page, pages: page.pages })}>
                  {page.page > 1 && (
                    <LiveLink className="btn btn--outline btn--sm" href={toHref(q, { page: page.page - 1 })} toResults>
                      {t("prev")}
                    </LiveLink>
                  )}
                  <span className="tnum">{t("page", { page: page.page, pages: page.pages })}</span>
                  {page.page < page.pages && (
                    <LiveLink className="btn btn--outline btn--sm" href={toHref(q, { page: page.page + 1 })} toResults>
                      {t("next")}
                    </LiveLink>
                  )}
                </nav>
              )}
            </ResultsRegion>
          </div>
        </CatalogProvider>
      </div>
    </main>
  );
}
