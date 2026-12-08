import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { site } from "@/config/site";
import { getFacets, queryPublicStock } from "@/lib/inventory/repo";
import { brandGroups, many, TYPE_GROUPS, TYPE_KEYS, typeCounts, type TypeKey } from "@/lib/inventory/groups";
import { SORT_KEYS, type ListingKind, type SortKey } from "@/lib/inventory/types";
import { formatEur } from "@/lib/format";
import { carById, carName, carYears, matchCars } from "@/lib/inventory/cars";
import { carResultsHref, withStock } from "@/lib/inventory/car-stock";
import { JsonLd, breadcrumbLd } from "@/components/json-ld";
import { Chevron, Close } from "@/components/icons";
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
    car: one("car").slice(0, 120),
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
  if (v.q && v.car) out.set("car", v.car);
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
    makes: q.brands.length ? (makes.length ? makes : ["—"]) : undefined,
    kinds: kinds.length ? kinds : undefined,
    sort: q.sort,
    page: q.page,
  });

  const chosen = q.car ? carById(q.car) : null;
  const car = chosen && chosen.searchCode.toLowerCase() === q.q.toLowerCase() ? chosen : null;
  const named = !car && q.q ? matchCars(q.q) : [];
  if (named.length === 1 && page.total === 0) redirect(carResultsHref(named[0]));
  const cars = named.length ? await withStock(named) : [];

  const sorts = SORT_KEYS.filter((s) => facets.hasPrices || !s.startsWith("price"));
  const typeLabel = (k: TypeKey) => (k === "assembly" ? t("assemblies") : t("components"));
  const active = [
    ...(q.q ? [{ label: car ? carName(car.car) : t("searchChip", { q: q.q }), href: toHref(q, { q: "", car: "" }) }] : []),
    ...q.brands.map((b) => ({ label: brands.find((g) => g.key === b)?.label ?? b, href: toHref(q, { brands: q.brands.filter((x) => x !== b) }) })),
    ...q.types.map((k) => ({ label: typeLabel(k), href: toHref(q, { types: q.types.filter((x) => x !== k) }) })),
  ];

  return (
    <main>
      <JsonLd
        data={breadcrumbLd(site.url, [
          { name: "Home", path: "/" },
          { name: t("title"), path: "/engines" },
        ])}
      />
      <div className="wrap">
        <header className="page-head seq">
          <h1 className="display display--md" data-seq style={{ ["--d" as string]: "80ms" }}>
            {t("h1")}
          </h1>
          <p className="lead" data-seq style={{ ["--d" as string]: "240ms" }}>
            {t("lead")}
          </p>
          <div id="search" data-seq style={{ ["--d" as string]: "320ms", marginTop: 10, maxWidth: 710 }}>
            <Finder id="catalog-q" variant="dark" defaultValue={car ? carName(car.car) : q.q} keep={{ brand: q.brands, type: q.types }} />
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
              {car && (
                <section className="fit" aria-labelledby="fit-h">
                  <h2 id="fit-h" className="fit__title">
                    {carName(car.car)} {car.car.chassisText && <span className="fit__chassis">{car.car.chassisText}</span>}
                  </h2>
                  <p>{t("fitLine", { family: car.family.name, code: car.searchCode })}</p>
                  {(carYears(car.car) || car.car.note) && (
                    <p className="fit__small">{[carYears(car.car) ? t("fitYears", { years: carYears(car.car) ?? "" }) : null, car.car.note].filter(Boolean).join(" · ")}</p>
                  )}
                  <p className="fit__small">{t("fitConfirm")}</p>
                  <a className="link-red" href={`/contact?type=fitment&vehicle=${encodeURIComponent(carName(car.car) + (car.car.chassisText ? " (" + car.car.chassisText + ")" : ""))}`}>
                    {t("fitCheck")}
                    <Chevron size={11} />
                  </a>
                </section>
              )}
              {cars.length > 0 && (
                <section className="fit" aria-labelledby="fit-h">
                  <h2 id="fit-h" className="fit__title">
                    {t("carsTitle", { q: q.q })}
                  </h2>
                  <ul className="fit__cars">
                    {cars.map((c) => (
                      <li key={c.id}>
                        <a href={c.href}>
                          <span className="fit__car">{c.name}</span>
                          <span className={`fit__count${c.count ? "" : " fit__count--source"}`}>{c.count ? t("carCount", { count: c.count }) : t("carSource")}</span>
                          <span className="fit__meta">{[c.chassis, c.years, t("carEngine", { family: c.family })].filter(Boolean).join(" · ")}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                  <p className="fit__small">{t("fitConfirm")}</p>
                </section>
              )}
              <div className="results-bar">
                <p id="results-h" role="status" className="tnum">
                  {page.total === 0 && cars.length > 0 ? t("carsMatch", { count: cars.length }) : t("results", { count: page.total })}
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

              {page.items.length === 0 && cars.length > 0 ? null : page.items.length === 0 ? (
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
                <>
                  <h2 className="sr-only">{t("listTitle")}</h2>
                  <ul className="cards">
                    {page.items.map((e, i) => (
                      <li key={e.id} style={{ display: "grid" }} data-reveal>
                        <EngineCard
                          e={e}
                          kindLabel={e.listingKind.value ? tk(e.listingKind.value) : null}
                          familyLabel={(series) => t("family", { family: series })}
                          noPhotoLabel={t("noPhoto")}
                          priceLabel={e.price ? formatEur(e.price.amountEur) : null}
                          eager={i < 3}
                        />
                      </li>
                    ))}
                  </ul>
                </>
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
