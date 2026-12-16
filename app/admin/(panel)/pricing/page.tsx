import { requirePermission } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatEur } from "@/lib/format";
import { CONDITIONS, LISTING_KINDS } from "@/lib/inventory/types";
import { listSuppliers, missingPriceCount, pendingOfferCount, pricingPage, PRICING_SORTS, type PricingFilter, type PricingSort } from "@/lib/inventory/pricing";
import { setStartingPriceAction } from "../../pricing-actions";
import { SelectAll } from "../select-all";
import { BulkPriceForm } from "./bulk-form";

export const metadata = { title: "Pricing" };

type Props = { searchParams: Promise<Record<string, string | undefined>> };

const label = (s: string) => s.replace(/_/g, " ");
const eur = (cents: number | null) => (cents == null ? null : formatEur(cents / 100));

const COLUMNS: { key: PricingSort | null; label: string; numeric?: boolean }[] = [
  { key: "code", label: "Engine" },
  { key: null, label: "Configuration" },
  { key: null, label: "Status" },
  { key: "cost", label: "Supplier cost", numeric: true },
  { key: "starting", label: "Public starting price (€)", numeric: true },
  { key: null, label: "Exact price", numeric: true },
  { key: "updated", label: "Updated" },
  { key: null, label: "Action" },
];

export default async function PricingPage({ searchParams }: Props) {
  const user = await requirePermission("inventory.read");
  const mayEdit = can(user.role, "inventory.publish");
  const sp = await searchParams;
  const sort = (sp.sort && sp.sort in PRICING_SORTS ? sp.sort : "code") as PricingSort;
  const dir = sp.dir === "desc" ? "desc" : "asc";
  const filter: PricingFilter = {
    q: sp.q?.trim().slice(0, 60) || undefined,
    make: sp.make?.trim().slice(0, 60) || undefined,
    kind: LISTING_KINDS.includes(sp.kind as never) ? sp.kind : undefined,
    condition: CONDITIONS.includes(sp.condition as never) ? sp.condition : undefined,
    supplierId: /^\d+$/.test(sp.supplier ?? "") ? Number(sp.supplier) : undefined,
    missing: sp.missing === "1",
    sort,
    dir,
  };
  const [page, suppliers, missing, pending] = await Promise.all([pricingPage(filter, Number(sp.page) || 1), listSuppliers(), missingPriceCount(), pendingOfferCount()]);
  const filtered = Boolean(filter.q || filter.make || filter.kind || filter.condition || filter.supplierId || filter.missing);
  const query = new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string" && !["saved", "error"].includes(e[0]))).toString();

  const link = (over: Record<string, string | null>) => {
    const q = new URLSearchParams(query);
    for (const [k, v] of Object.entries(over)) {
      if (v === null) q.delete(k);
      else q.set(k, v);
    }
    const s = q.toString();
    return s ? `/admin/pricing?${s}` : "/admin/pricing";
  };
  const sortLink = (key: PricingSort) => link({ sort: key, dir: sort === key && dir === "asc" ? "desc" : "asc", page: null });

  return (
    <div className="grid gap-6">
      <div className="admin-head">
        <div>
          <p className="label">Pricing</p>
          <h1 className="h2">
            {page.total} listing{page.total === 1 ? "" : "s"}
            {filtered ? " match" : ""}
          </h1>
          <p className="muted prose-sm">
            The public starting price is what every visitor sees as “Starting from”. Supplier costs stay private. A quotation confirms the final amount; the exact verified price,
            where one is set, is what checkout charges.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a className="btn btn--secondary" href={`/admin/pricing/export${query ? `?${query}` : ""}`} download>
            Export CSV
          </a>
          <a className="btn btn--secondary" href="/admin/pricing/suppliers">
            Suppliers
          </a>
          <a className="btn btn--secondary" href="/admin/pricing/import">
            Import a supplier price list
          </a>
          <a className="btn" href="/admin/pricing/offers?status=pending_review">
            Review offers{pending > 0 ? ` (${pending})` : ""}
          </a>
        </div>
      </div>

      {missing > 0 && !filter.missing && (
        <p className="notice notice--warn" role="status" data-testid="missing-prices">
          <span style={{ gridColumn: "1 / -1" }}>
            <strong>
              {missing} published listing{missing === 1 ? "" : "s"} still show{missing === 1 ? "s" : ""} “price on request”.
            </strong>{" "}
            Every published engine should carry a starting price before the commercial launch.{" "}
            <a className="link" href="/admin/pricing?missing=1">
              Show only those
            </a>
          </span>
        </p>
      )}
      {sp.saved && (
        <p className="notice notice--ok" role="status" data-testid="price-saved">
          <span style={{ gridColumn: "1 / -1" }}>
            The starting price of <span className="mono">{sp.saved}</span> was saved and is live on the site.
          </span>
        </p>
      )}
      {sp.error && (
        <p className="notice notice--warn" role="alert">
          <span style={{ gridColumn: "1 / -1" }}>{sp.error}</span>
        </p>
      )}

      <form className="admin-card flex flex-wrap items-end gap-3" method="get">
        <div className="field">
          <label htmlFor="q">Search</label>
          <input id="q" name="q" className="input" defaultValue={sp.q ?? ""} placeholder="Engine code, part number or em-0001" />
        </div>
        <div className="field">
          <label htmlFor="make">Manufacturer</label>
          <input id="make" name="make" className="input" defaultValue={sp.make ?? ""} placeholder="BMW" style={{ width: 130 }} />
        </div>
        <div className="field">
          <label htmlFor="kind">Configuration</label>
          <select id="kind" name="kind" className="select" defaultValue={filter.kind ?? ""}>
            <option value="">All</option>
            {LISTING_KINDS.map((k) => (
              <option key={k} value={k}>
                {label(k)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="condition">Condition</label>
          <select id="condition" name="condition" className="select" defaultValue={filter.condition ?? ""}>
            <option value="">All</option>
            {CONDITIONS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="supplier">Supplier</label>
          <select id="supplier" name="supplier" className="select" defaultValue={sp.supplier ?? ""}>
            <option value="">All</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <label className="check" style={{ alignSelf: "center" }}>
          <input type="checkbox" name="missing" value="1" defaultChecked={filter.missing} />
          <span>Missing a public price</span>
        </label>
        {sort !== "code" && <input type="hidden" name="sort" value={sort} />}
        {dir === "desc" && <input type="hidden" name="dir" value="desc" />}
        <button className="btn" type="submit">
          Filter
        </button>
        {filtered && (
          <a className="btn btn--secondary" href="/admin/pricing">
            Clear filters
          </a>
        )}
      </form>

      {page.items.length === 0 ? (
        <div className="admin-card grid gap-2">
          <p>
            <strong>{filtered ? "No listing matches these filters." : "There are no listings yet."}</strong>
          </p>
          {filter.missing && !filtered && <p className="muted prose-sm">Every published listing has a public price. Nothing to resolve.</p>}
        </div>
      ) : (
        <BulkPriceForm mayEdit={mayEdit}>
          <input type="hidden" name="query" value={query} />
          {mayEdit && <SelectAll name="ids" label="Tick every listing on this page" />}
          <div className="admin-card table-scroll" style={{ padding: 0 }}>
            <table className="data-table data-table--stack">
              <thead>
                <tr>
                  {mayEdit && (
                    <th scope="col">
                      <span className="sr-only">Tick</span>
                    </th>
                  )}
                  {COLUMNS.map((c) => (
                    <th
                      key={c.label}
                      scope="col"
                      aria-sort={c.key && sort === c.key ? (dir === "asc" ? "ascending" : "descending") : undefined}
                      className={c.numeric ? "num" : undefined}
                    >
                      {c.key ? (
                        <a className="sort-link" href={sortLink(c.key)}>
                          {c.label}
                          <span aria-hidden="true" className="sort-link__mark" data-dir={sort === c.key ? dir : "none"} />
                        </a>
                      ) : (
                        c.label
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {page.items.map((r) => {
                  const cost = r.supplierCostCents ?? r.bestOfferCents;
                  const missingHere = r.publication === "published" && !r.isExample && r.startingPriceCents == null && !r.fixedVerified;
                  return (
                    <tr key={r.id}>
                      {mayEdit && (
                        <td data-label="Tick">
                          <input type="checkbox" name="ids" value={r.id} aria-label={`Tick ${r.id} ${r.code}`} />
                        </td>
                      )}
                      <td data-label="Engine">
                        <a className="link mono" href={`/admin/inventory/${r.id}#pricing`}>
                          {r.id}
                        </a>
                        <span className="code" style={{ display: "block" }}>
                          {r.manufacturer} {r.code}
                        </span>
                      </td>
                      <td data-label="Configuration">
                        {label(r.listingKind)}
                        {r.condition !== "unknown" && <span className="muted"> · {r.condition}</span>}
                      </td>
                      <td data-label="Status">
                        <span className={`chip ${r.publication === "published" ? "chip--ok" : "chip--muted"}`}>{r.publication}</span>
                        {missingHere && (
                          <span className="chip chip--warn" style={{ marginLeft: 6 }}>
                            no public price
                          </span>
                        )}
                        {r.offersPending > 0 && (
                          <a className="chip chip--warn" style={{ marginLeft: 6 }} href={`/admin/pricing/offers?engine=${r.id}`}>
                            {r.offersPending} offer{r.offersPending > 1 ? "s" : ""}
                          </a>
                        )}
                      </td>
                      <td data-label="Supplier cost" className="tnum num">
                        {cost != null ? (
                          <>
                            {eur(cost)}
                            <span className="muted prose-sm" style={{ display: "block" }}>
                              {r.supplierCostCents != null ? (r.preferredSupplierName ?? "recorded") : "best offer"}
                            </span>
                          </>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td data-label="Public starting price (€)" className="num">
                        {mayEdit ? (
                          <span className="flex items-center gap-2" style={{ justifyContent: "flex-end" }}>
                            {/* Belongs to the row's own form (rendered after the table), not the bulk form. */}
                            <input
                              name="starting_price_eur"
                              form={`price-${r.id}`}
                              className="input tnum"
                              inputMode="decimal"
                              defaultValue={r.startingPriceCents != null ? (r.startingPriceCents / 100).toFixed(2).replace(/\.00$/, "") : ""}
                              aria-label={`Public starting price of ${r.id} in euros`}
                              style={{ width: 110, textAlign: "right" }}
                            />
                            <button className="btn btn--secondary btn--sm" type="submit" form={`price-${r.id}`} aria-label={`Save the starting price of ${r.id}`}>
                              Save
                            </button>
                          </span>
                        ) : (
                          <span className="tnum">{eur(r.startingPriceCents) ?? "—"}</span>
                        )}
                      </td>
                      <td data-label="Exact price" className="tnum num">
                        {r.fixedPriceEur != null ? (
                          <>
                            {formatEur(r.fixedPriceEur)}
                            {!r.fixedVerified && (
                              <span className="muted prose-sm" style={{ display: "block" }}>
                                not verified
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td data-label="Updated" className="tnum" style={{ whiteSpace: "nowrap" }}>
                        {r.startingUpdatedAt ? r.startingUpdatedAt.slice(0, 10) : "—"}
                        {r.startingUpdatedBy && (
                          <span className="muted prose-sm" style={{ display: "block" }}>
                            {r.startingUpdatedBy}
                          </span>
                        )}
                      </td>
                      <td data-label="Action" className="prose-sm">
                        <a className="link" href={`/admin/inventory/${r.id}#pricing`}>
                          Edit
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </BulkPriceForm>
      )}

      {/* One small form per row for the inline Save; the fields in the table point here via form="". */}
      {mayEdit &&
        page.items.map((r) => (
          <form key={r.id} id={`price-${r.id}`} action={setStartingPriceAction} hidden aria-hidden="true">
            <input type="hidden" name="row" value={r.id} />
            <input type="hidden" name="query" value={query} />
          </form>
        ))}

      {page.pages > 1 && (
        <nav className="list-pager" aria-label="Pages">
          {page.page > 1 ? (
            <a className="btn btn--secondary btn--sm" href={link({ page: page.page - 1 > 1 ? String(page.page - 1) : null })} rel="prev">
              Previous
            </a>
          ) : (
            <span />
          )}
          <span className="tnum">
            Page {page.page} of {page.pages}
          </span>
          {page.page < page.pages ? (
            <a className="btn btn--secondary btn--sm" href={link({ page: String(page.page + 1) })} rel="next">
              Next
            </a>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  );
}
