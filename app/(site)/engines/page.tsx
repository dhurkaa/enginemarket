import { pageAlternates, shareBasics } from "@/lib/seo/alternates";
import { linker } from "@/i18n/server";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { site } from "@/config/site";
import { catalogue, facets as readFacets } from "@/lib/inventory/public";
import { brandGroups, many, TYPE_GROUPS, TYPE_KEYS, typeCounts, type TypeKey } from "@/lib/inventory/groups";
import { FUELS, SORT_KEYS, type Fuel, type ListingKind, type SortKey } from "@/lib/inventory/types";
import { summarise } from "@/lib/inventory/summary";
import { carById, carName, carYears, matchCars } from "@/lib/inventory/cars";
import { carResultsHref, withStock } from "@/lib/inventory/car-stock";
import { JsonLd, breadcrumbLd } from "@/components/json-ld";
import { itemListLd } from "@/lib/seo/structured";
import { searchTerm } from "@/lib/analytics/core";
import { TrackOnce } from "@/components/analytics";
import { displayCode, enginePath } from "@/lib/format";
import { Chevron, Close } from "@/components/icons";
import { EngineCard } from "@/components/engine-card";
import { ShortlistStrip } from "@/components/shortlist";
import { Finder } from "@/components/finder";
import { CatalogFilters, CatalogProvider, LiveLink, ResultsRegion, SortControl, ViewToggle, type FilterGroup } from "@/components/catalog-live";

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
    fuels: many(p.fuel).filter((f): f is Fuel => FUELS.includes(f as Fuel)),
    families: many(p.family)
      .map((f) => f.trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 12),
    stock: many(p.stock).includes("in_stock"),
    view: one("view") === "list" ? ("list" as const) : ("grid" as const),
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
  v.fuels.forEach((f) => out.append("fuel", f));
  v.families.forEach((f) => out.append("family", f));
  if (v.stock) out.set("stock", "in_stock");
  if (v.sort !== "relevance") out.set("sort", v.sort);
  if (v.view === "list") out.set("view", "list");
  if (v.page > 1) out.set("page", String(v.page));
  const s = out.toString();
  return s ? `/engines?${s}` : "/engines";
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const lp = await linker();
  const t = await getTranslations("catalog");
  const q = readQuery(await searchParams);
  const title = q.q ? t("titleSearch", { q: q.q }) : t("title");
  const filtered = Boolean(q.q || q.brands.length || q.types.length || q.fuels.length || q.families.length || q.stock || q.view === "list" || q.page > 1);
  return {
    title,
    description: t("description"),
    alternates: await pageAlternates("/engines"),
    robots: filtered ? { index: false, follow: true } : undefined,
    openGraph: { ...(await shareBasics()), title, description: t("description"), url: lp("/engines") },
  };
}

export default async function CatalogPage({ searchParams }: Props) {
  const lp = await linker();
  const t = await getTranslations("catalog");
  const ts = await getTranslations("specs");
  const tl = await getTranslations("shortlist");
  const tn = await getTranslations("nav");
  const q = readQuery(await searchParams);
  const facets = await readFacets();
  const brands = brandGroups(facets.makes);
  const types = typeCounts(facets.kinds);

  const makes = brands.filter((b) => q.brands.includes(b.key)).flatMap((b) => b.makes);
  const kinds = q.types.flatMap((k) => [...TYPE_GROUPS[k]] as ListingKind[]);
  // Only families that exist in the stock are asked for; an unknown one in the address matches nothing.
  const families = q.families.filter((f) => facets.families.some((x) => x.value === f));
  const page = await catalogue({
    q: q.q || undefined,
    makes: q.brands.length ? (makes.length ? makes : ["—"]) : undefined,
    kinds: kinds.length ? kinds : undefined,
    fuels: q.fuels.length ? q.fuels : undefined,
    families: families.length ? families : q.families.length ? ["—"] : undefined,
    availability: q.stock ? "in_stock" : undefined,
    sort: q.sort,
    page: q.page,
  });

  const chosen = q.car ? carById(q.car) : null;
  const car = chosen && chosen.searchCode.toLowerCase() === q.q.toLowerCase() ? chosen : null;
  const named = !car && q.q ? matchCars(q.q) : [];
  if (named.length === 1 && page.total === 0) redirect(lp(carResultsHref(named[0])));
  const cars = named.length ? await withStock(named) : [];

  const sorts = SORT_KEYS.filter((s) => facets.hasPrices || !s.startsWith("price"));
  const typeLabel = (k: TypeKey) => (k === "assembly" ? t("assemblies") : t("components"));
  const active = [
    ...(q.q ? [{ label: car ? carName(car.car) : t("searchChip", { q: q.q }), href: toHref(q, { q: "", car: "" }) }] : []),
    ...q.brands.map((b) => ({ label: brands.find((g) => g.key === b)?.label ?? b, href: toHref(q, { brands: q.brands.filter((x) => x !== b) }) })),
    ...q.types.map((k) => ({ label: typeLabel(k), href: toHref(q, { types: q.types.filter((x) => x !== k) }) })),
    ...q.fuels.map((f) => ({ label: ts(`fuel.${f}`), href: toHref(q, { fuels: q.fuels.filter((x) => x !== f) }) })),
    ...q.families.map((f) => ({ label: t("family", { family: f }), href: toHref(q, { families: q.families.filter((x) => x !== f) }) })),
    ...(q.stock ? [{ label: t("inStock"), href: toHref(q, { stock: false }) }] : []),
  ];

  // A filter is offered only when it splits the stock: a group with one possible answer is noise.
  const splits = (n: number) => n > 0 && n < facets.total;
  const groups: FilterGroup[] = [
    { name: "brand", legend: t("manufacturer"), options: brands.map((b) => ({ value: b.key, label: b.label, count: b.count })) },
    {
      name: "type",
      legend: t("productType"),
      options: TYPE_KEYS.filter((k) => types[k] > 0 || q.types.includes(k)).map((k) => ({ value: k, label: typeLabel(k), count: types[k] })),
    },
    // Mechanics think in families: all B58 stock at once. Offered when the stock spans more than one.
    ...(facets.families.length > 1 || q.families.length
      ? [{ name: "family", legend: t("familyTitle"), options: facets.families.slice(0, 12).map((f) => ({ value: f.value, label: f.value, count: f.count })) }]
      : []),
    ...(facets.fuels.length > 1 || q.fuels.length
      ? [{ name: "fuel", legend: t("fuelTitle"), options: facets.fuels.map((f) => ({ value: f.value, label: ts(`fuel.${f.value}`), count: f.count })) }]
      : []),
    ...(splits(facets.inStock) || q.stock ? [{ name: "stock", legend: t("availabilityTitle"), options: [{ value: "in_stock", label: t("inStock"), count: facets.inStock }] }] : []),
  ];

  return (
    <main>
      <JsonLd
        data={breadcrumbLd(site.url, [
          { name: tn("homeCrumb"), path: lp("/") },
          { name: t("title"), path: lp("/engines") },
        ])}
      />
      <JsonLd
        data={itemListLd(
          site.url,
          t("title"),
          page.items.map((e) => ({ name: `${e.manufacturer} ${displayCode(e.code)}`, path: lp(enginePath(e)), image: e.photos[0]?.url })),
          page.total,
          (page.page - 1) * page.pageSize,
        )}
      />
      {q.q && <TrackOnce name="Search" props={{ term: searchTerm(q.q), results: page.total }} />}
      <div className="wrap">
        <header className="page-head seq">
          <h1 className="display display--md" data-seq style={{ ["--d" as string]: "80ms" }}>
            {t("h1")}
          </h1>
          <p className="lead" data-seq style={{ ["--d" as string]: "240ms" }}>
            {t("lead")}
          </p>
          <p className="page-head__meta label" data-seq="fade" style={{ ["--d" as string]: "280ms" }}>
            {t("summary", { count: facets.total, makers: brands.map((b) => b.label.split(" / ")[0]).join(" · ") })}
          </p>
          <div id="search" data-seq style={{ ["--d" as string]: "320ms", marginTop: 10, maxWidth: 710 }}>
            <Finder
              id="catalog-q"
              variant="dark"
              defaultValue={car ? carName(car.car) : q.q}
              keep={{ brand: q.brands, type: q.types, fuel: q.fuels, family: q.families, stock: q.stock ? ["in_stock"] : [], view: q.view === "list" ? ["list"] : [] }}
            />
          </div>
        </header>

        <CatalogProvider>
          <div className="catalog">
            <CatalogFilters total={page.total} groups={groups} />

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
                  <a
                    className="link-red"
                    href={lp(`/contact?type=fitment&vehicle=${encodeURIComponent(carName(car.car) + (car.car.chassisText ? " (" + car.car.chassisText + ")" : ""))}`)}
                  >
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
                        <a href={lp(c.href)}>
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
                <div className="results-bar__tools">
                  <ViewToggle value={q.view} />
                  <SortControl value={q.sort} options={sorts.map((s) => ({ value: s, label: t(`sorts.${s}`) }))} />
                </div>
              </div>

              {active.length > 0 && (
                <ul className="active-filters">
                  {active.map((a) => (
                    <li key={a.href}>
                      <LiveLink href={lp(a.href)} aria-label={t("remove", { label: a.label })}>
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
                    <LiveLink className="btn btn--outline btn--sm" href={lp("/engines")}>
                      {t("emptyReset")}
                    </LiveLink>
                    <a className="btn btn--red btn--sm" href={lp(`/sourcing${q.q ? `?code=${encodeURIComponent(q.q)}` : ""}`)}>
                      {t("emptySourcing")}
                    </a>
                  </div>
                </div>
              ) : (
                <>
                  <h2 className="sr-only">{t("listTitle")}</h2>
                  <ul className={`cards${q.view === "list" ? " cards--list" : ""}`}>
                    {page.items.map((e, i) => (
                      <li key={e.id} data-reveal>
                        <EngineCard s={summarise(e)} eager={i < 3} />
                      </li>
                    ))}
                  </ul>
                </>
              )}

              {page.pages > 1 && (
                <nav className="pager" aria-label={t("page", { page: page.page, pages: page.pages })}>
                  {page.page > 1 && (
                    <LiveLink className="btn btn--outline btn--sm" href={lp(toHref(q, { page: page.page - 1 }))} toResults>
                      {t("prev")}
                    </LiveLink>
                  )}
                  <span className="tnum">{t("page", { page: page.page, pages: page.pages })}</span>
                  {page.page < page.pages && (
                    <LiveLink className="btn btn--outline btn--sm" href={lp(toHref(q, { page: page.page + 1 }))} toResults>
                      {t("next")}
                    </LiveLink>
                  )}
                </nav>
              )}
            </ResultsRegion>
          </div>
        </CatalogProvider>
        <ShortlistStrip list="recent" title={tl("recentTitle")} />
      </div>
    </main>
  );
}
