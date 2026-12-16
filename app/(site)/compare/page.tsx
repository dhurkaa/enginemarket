import { linker, pageLocale } from "@/i18n/server";
import type { Metadata } from "next";
import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { getPublicEnginesByIds } from "@/lib/inventory/repo";
import { summarise } from "@/lib/inventory/summary";
import { engineReference } from "@/content/engines.en";
import { formatCc, formatEur, formatKm, formatNumber, kwToPs } from "@/lib/format";
import type { PublicEngine, Shown, Verification } from "@/lib/inventory/types";
import { COMPARE_MAX } from "@/lib/shortlist-limits";
import { CompareRemove } from "@/components/compare-remove";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("shortlist");
  return { title: t("compareMeta"), robots: { index: false, follow: true } };
}

type Cell = { value: string | null; note?: string | null; plain?: boolean };

export default async function ComparePage({ searchParams }: Props) {
  const locale = await pageLocale();
  const lp = await linker();
  const sp = await searchParams;
  const raw = Array.isArray(sp.ids) ? sp.ids.join(",") : (sp.ids ?? "");
  const ids = raw
    .slice(0, 200)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, COMPARE_MAX);
  const engines = await getPublicEnginesByIds(ids);
  const t = await getTranslations("shortlist");
  const tp = await getTranslations("pdp");
  const ts = await getTranslations("specs");
  const tk = await getTranslations("kind");
  const tpr = await getTranslations("pricing");

  if (engines.length < 2) {
    return (
      <main className="collection">
        <div className="wrap">
          <header className="page-head">
            <h1 className="display display--md">{t("compareH1")}</h1>
          </header>
          <div className="empty" style={{ marginBottom: 72 }}>
            <h2 className="h3">{t("compareEmptyTitle")}</h2>
            <p className="muted">{t("compareEmptyLine")}</p>
            <a className="btn btn--red btn--sm" href={lp("/engines")}>
              {t("savedBrowse")}
            </a>
          </div>
        </div>
      </main>
    );
  }

  const source = (s: Verification) => (s === "verified" ? null : tp(`source.${s}`));
  const shown = <T,>(s: Shown<T>, fmt: (v: T) => string): Cell => (s.value == null ? { value: null } : { value: fmt(s.value), note: source(s.status) });
  const unit: [string, (e: PublicEngine) => Cell, boolean][] = [
    [tp("productType"), (e) => (e.listingKind.value ? { value: tk(e.listingKind.value) } : { value: null }), false],
    [ts("fuelLabel"), (e) => shown(e.fuel, (v) => ts(`fuel.${v}`)), false],
    [ts("displacement"), (e) => shown(e.displacementCc, formatCc), true],
    [ts("power"), (e) => shown(e.powerKw, (v) => `${formatNumber(v, locale)} kW · ${kwToPs(v)} PS`), true],
    [ts("mileage"), (e) => shown(e.mileageKm, formatKm), true],
    [ts("condition"), (e) => shown(e.condition, (v) => ts(`conditions.${v}`)), false],
    [ts("tested"), (e) => shown(e.testStatus, (v) => ts(`tests.${v}`)), false],
    [ts("included"), (e) => shown(e.included, (v) => v.join(", ")), false],
    [tp("availability"), (e) => ({ value: tp(`status.${e.reservedUntil ? "reserved" : e.stockStatus}`) }), false],
    [
      tp("price"),
      (e) =>
        e.price
          ? { value: formatEur(e.price.amountEur, locale) }
          : e.startingPriceCents != null
            ? { value: tpr("from", { price: formatEur(e.startingPriceCents / 100, locale) }), note: tpr("subject") }
            : { value: tp("priceOnRequest"), plain: true },
      true,
    ],
  ];
  const unitRows = unit.map(([label, get, mono]) => ({ label, mono, cells: engines.map(get) })).filter((r) => r.cells.some((c) => c.value != null));

  const refs = engines.map((e) => engineReference(e.manufacturer, e.code));
  const factLabels = [...new Set(refs.flatMap((r) => r?.facts.map(([k]) => k) ?? []))];
  const familyRows = factLabels.map((label) => ({
    label,
    mono: false,
    cells: refs.map((r): Cell => ({ value: r?.facts.find(([k]) => k === label)?.[1] ?? null })),
  }));

  const differs = (cells: Cell[]) => new Set(cells.map((c) => c.value ?? "")).size > 1;
  const without = (id: string) =>
    `/compare?ids=${engines
      .filter((e) => e.id !== id)
      .map((e) => e.id)
      .join(",")}`;
  const cards = engines.map(summarise);

  // Differences are marked among the units themselves; engine families differ by nature.
  const body = (rows: { label: string; mono: boolean; cells: Cell[] }[], mark: boolean) =>
    rows.map((r) => {
      const d = mark && differs(r.cells);
      return (
        <tr key={r.label} data-differs={d || undefined}>
          <th scope="row">
            {r.label}
            {d && <span className="sr-only"> ({t("differs")})</span>}
          </th>
          {r.cells.map((c, i) => (
            <td key={engines[i].id}>
              {c.value == null ? (
                <span className="compare__none">{t("notStated")}</span>
              ) : (
                <>
                  <span className={r.mono && !c.plain ? "data" : undefined}>{c.value}</span>
                  {c.note && <small className="spec__note">{c.note}</small>}
                </>
              )}
            </td>
          ))}
        </tr>
      );
    });

  return (
    <main className="collection">
      <div className="wrap">
        <header className="page-head seq">
          <h1 className="display display--md" data-seq style={{ ["--d" as string]: "80ms" }}>
            {t("compareH1")}
          </h1>
          <p className="lead" data-seq style={{ ["--d" as string]: "200ms" }}>
            {t("compareLead")}
          </p>
        </header>

        {unitRows.some((r) => differs(r.cells)) && (
          <label className="check compare-diff">
            <input type="checkbox" aria-controls="unit-comparison" /> {t("differences")}
          </label>
        )}
        <div className="compare" role="region" aria-label={t("compareH1")} tabIndex={0} style={{ ["--cols" as string]: engines.length }}>
          <table>
            <thead>
              <tr>
                <td />
                {cards.map((s) => (
                  <th key={s.id} scope="col">
                    <div className="compare__head">
                      <div data-engine-photo className={`compare__media${s.photo && !s.photo.cut ? " compare__media--photo" : ""}`}>
                        {s.photo && <Image src={s.photo.src} alt={s.photo.alt} fill sizes="(max-width: 760px) 50vw, 340px" />}
                      </div>
                      <CompareRemove id={s.id} href={lp(without(s.id))} label={t("uncompare", { label: s.label })} />
                      <span className="card__maker">{s.maker}</span>
                      <a data-engine-link className="compare__code data" href={lp(s.href)}>
                        {s.code}
                      </a>
                      <a className="btn btn--outline btn--sm" href={lp(`/contact?type=quote&engine=${encodeURIComponent(s.id)}`)}>
                        {t("quote")}
                      </a>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody id="unit-comparison">
              <tr className="compare__section">
                <th scope="colgroup" colSpan={engines.length + 1}>
                  <span className="label">{t("unit")}</span>
                </th>
              </tr>
              {body(unitRows, true)}
            </tbody>
            {familyRows.length > 0 && (
              <tbody>
                <tr className="compare__section">
                  <th scope="colgroup" colSpan={engines.length + 1}>
                    <span className="label">{t("family")}</span>
                    <span className="compare__section-note">{t("familyNote")}</span>
                  </th>
                </tr>
                {body(familyRows, false)}
              </tbody>
            )}
          </table>
        </div>
      </div>
    </main>
  );
}
