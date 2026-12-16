import Image from "next/image";
import { GRADES, site } from "@/config/site";
import {
  CONDITIONS,
  FUELS,
  LISTING_KINDS,
  PUBLICATIONS,
  STOCK_STATUSES,
  TEST_STATUSES,
  VERIFICATIONS,
  type Engine,
  type Supplier,
  type SupplierOffer,
  type VerifiableField,
} from "@/lib/inventory/types";
import { publishProblems, statusOf } from "@/lib/inventory/rules";
import type { PriceHistoryEntry } from "@/lib/inventory/pricing";
import { formatEur } from "@/lib/format";
import { deleteEngineAction, photoAction, quickStatusAction, saveEngineAction, uploadPhotosAction } from "../../actions";

const eurOf = (cents: number | null | undefined) => (cents == null ? "" : (cents / 100).toFixed(2).replace(/\.00$/, ""));

/** One audit entry as a sentence: what changed, from what to what. */
function historyLine(h: PriceHistoryEntry): string {
  const d = h.data as {
    before?: Record<string, number | null>;
    after?: Record<string, number | null>;
    source?: string;
    op?: string;
    supplier?: string;
    costCents?: number;
    status?: string;
  };
  const fmt = (v: unknown) => (typeof v === "number" ? formatEur(v / 100) : "—");
  if (h.action === "offer.import") return `offer imported from ${d.supplier ?? "a supplier"} at ${fmt(d.costCents)}`;
  if (h.action === "offer.status") return `offer ${d.status}`;
  if (h.action === "engine.price_import") return "fixed price set from the price sheet";
  const bits: string[] = [];
  for (const k of ["startingPriceCents", "supplierCostCents"] as const) {
    if (d.after && k in d.after) bits.push(`${k === "startingPriceCents" ? "starting price" : "supplier cost"} ${fmt(d.before?.[k])} → ${fmt(d.after[k])}`);
  }
  return bits.join(", ") || `changed (${d.source ?? h.action})`;
}

const label = (s: string) => s.replace(/_/g, " ");

function StatusSelect({ e, field }: { e: Engine | null; field: VerifiableField }) {
  const v = e ? statusOf(e, field) : "pending";
  return (
    <select name={`status_${field}`} className="select vselect" defaultValue={v} aria-label={`Verification of ${field}`}>
      {VERIFICATIONS.map((s) => (
        <option key={s} value={s}>
          {label(s)}
        </option>
      ))}
    </select>
  );
}

function Row({
  label: l,
  htmlFor,
  children,
  field,
  e,
  hint,
}: {
  label: string;
  htmlFor: string;
  children: React.ReactNode;
  field?: VerifiableField;
  e: Engine | null;
  hint?: string;
}) {
  return (
    <div className="grid gap-2 border-b border-[var(--line)] py-4 md:grid-cols-[200px_minmax(0,1fr)_170px] md:items-start md:gap-4">
      <label htmlFor={htmlFor} className="h4" style={{ paddingTop: 12 }}>
        {l}
        {hint && (
          <span className="block prose-sm" style={{ fontWeight: 400 }}>
            {hint}
          </span>
        )}
      </label>
      <div>{children}</div>
      <div>{field ? <StatusSelect e={e} field={field} /> : null}</div>
    </div>
  );
}

export function EngineEditor({
  e,
  nextId,
  notice,
  suppliers = [],
  offers = [],
  history = [],
}: {
  e: Engine | null;
  nextId?: string;
  notice?: { saved?: string; error?: string; tab?: string };
  suppliers?: Supplier[];
  offers?: SupplierOffer[];
  history?: PriceHistoryEntry[];
}) {
  const problems = e ? publishProblems(e) : [];
  const fits = [...(e?.fitments ?? []), ...Array.from({ length: 3 }, () => null)];
  return (
    <div className="grid gap-6">
      <div className="admin-head">
        <div>
          <p className="label">
            <a className="link" href="/admin/inventory">
              Inventory
            </a>{" "}
            / {e?.id ?? nextId}
          </p>
          <h1 className="h2">{e ? `${e.manufacturer} ${e.code}` : "New listing"}</h1>
        </div>
        {e && (
          <div className="flex flex-wrap gap-2">
            {e.publication === "published" ? (
              <a className="btn btn--secondary btn--sm" href={`/engines/${e.slug}`} target="_blank" rel="noopener">
                View public page
              </a>
            ) : null}
            <form action={quickStatusAction} className="flex gap-2">
              <input type="hidden" name="id" value={e.id} />
              {e.publication === "published" ? (
                <button className="btn btn--secondary btn--sm" name="op" value="unpublish">
                  Unpublish
                </button>
              ) : (
                <button className="btn btn--sm" name="op" value="publish">
                  Publish
                </button>
              )}
              {e.stockStatus !== "sold" ? (
                <button className="btn btn--secondary btn--sm" name="op" value="sold">
                  Mark sold
                </button>
              ) : (
                <button className="btn btn--secondary btn--sm" name="op" value="on_request">
                  Back in stock
                </button>
              )}
            </form>
          </div>
        )}
      </div>

      {notice?.saved && (
        <p className="notice notice--ok" role="status">
          Saved.
        </p>
      )}
      {notice?.error && (
        <p className="notice notice--alert" role="alert">
          {notice.error}
        </p>
      )}
      {e?.isDemo && (
        <div className="notice notice--warn" role="note" data-testid="demo-listing">
          <span style={{ gridColumn: "1 / -1" }}>
            <b>Demo listing.</b> This is a demo listing, invented for showing the shop. It can never be published as stock, and it stays marked as an example record whatever is
            saved here.
          </span>
        </div>
      )}
      {e && problems.length > 0 && e.publication !== "published" && (
        <div className="notice notice--warn">
          <span style={{ gridColumn: "1 / -1" }}>
            <b>Before it can be published:</b> {problems.join(" ")}
          </span>
        </div>
      )}

      <form action={saveEngineAction} className="grid gap-4">
        {e && <input type="hidden" name="id" value={e.id} />}

        <section className="admin-card">
          <h2 className="h4">Identification</h2>
          <p className="prose-sm">
            The right-hand column says how far each value can be trusted. Only verified, supplier and reference values are shown publicly; pending and flagged values stay hidden.
          </p>
          <Row label="Manufacturer" htmlFor="manufacturer" e={e}>
            <input id="manufacturer" name="manufacturer" className="input" defaultValue={e?.manufacturer ?? ""} required list="makers" />
            <datalist id="makers">
              {["BMW", "Mercedes-Benz", "Mercedes-AMG", "Audi", "Volkswagen", "Porsche", "Skoda", "Seat", "Volvo", "Toyota"].map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </Row>
          <Row label="Engine code" htmlFor="code" e={e} field="code" hint="As stamped, e.g. B58B30B">
            <input id="code" name="code" className="input input--mono" defaultValue={e?.code ?? ""} required />
          </Row>
          <Row label="Aliases" htmlFor="aliases" e={e} hint="Comma separated: other ways buyers search">
            <input id="aliases" name="aliases" className="input input--mono" defaultValue={e?.aliases.join(", ") ?? ""} />
          </Row>
          <Row label="Family / title line" htmlFor="family" e={e} hint="e.g. B58 · 3.0 l inline-six turbo">
            <input id="family" name="family" className="input" defaultValue={e?.family ?? ""} />
          </Row>
          <Row label="SKU" htmlFor="sku" e={e} hint="Left empty, it is generated">
            <input id="sku" name="sku" className="input input--mono" defaultValue={e?.sku ?? ""} />
          </Row>
          <Row label="What is it" htmlFor="listing_kind" e={e} field="listingKind">
            <select id="listing_kind" name="listing_kind" className="select" defaultValue={e?.listingKind ?? "unknown"}>
              {LISTING_KINDS.map((k) => (
                <option key={k} value={k}>
                  {label(k)}
                </option>
              ))}
            </select>
          </Row>
        </section>

        <section className="admin-card">
          <h2 className="h4">Specification</h2>
          <Row label="Fuel" htmlFor="fuel" e={e} field="fuel">
            <select id="fuel" name="fuel" className="select" defaultValue={e?.fuel ?? ""}>
              <option value="">Unknown</option>
              {FUELS.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </Row>
          <Row label="Displacement (cm³)" htmlFor="displacement_cc" e={e} field="displacement" hint="Empty when unknown, never 0">
            <input id="displacement_cc" name="displacement_cc" className="input" inputMode="numeric" defaultValue={e?.displacementCc ?? ""} />
          </Row>
          <Row label="Power (kW)" htmlFor="power_kw" e={e} field="power" hint="Empty when unknown">
            <input id="power_kw" name="power_kw" className="input" inputMode="numeric" defaultValue={e?.powerKw ?? ""} />
          </Row>
          <Row label="Mileage (km)" htmlFor="mileage_km" e={e} field="mileage" hint="Empty when unknown; 0 only for a new engine">
            <input id="mileage_km" name="mileage_km" className="input" inputMode="numeric" defaultValue={e?.mileageKm ?? ""} />
          </Row>
          <Row label="Condition" htmlFor="condition" e={e} field="condition">
            <select id="condition" name="condition" className="select" defaultValue={e?.condition ?? "unknown"}>
              {CONDITIONS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Row>
          <Row label="Tested" htmlFor="test_status" e={e} field="testStatus">
            <select id="test_status" name="test_status" className="select" defaultValue={e?.testStatus ?? "unknown"}>
              {TEST_STATUSES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Row>
          <Row label="Grade" htmlFor="grade" e={e} field="grade" hint={site.features.gradesConfirmed ? undefined : "Not shown publicly until GRADES_CONFIRMED=true"}>
            <select id="grade" name="grade" className="select" defaultValue={e?.grade ?? ""}>
              <option value="">None</option>
              {GRADES.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </Row>
          <Row label="Included parts" htmlFor="included" e={e} field="included" hint="Comma separated">
            <input id="included" name="included" className="input" defaultValue={e?.included.join(", ") ?? ""} />
          </Row>
        </section>

        <section className="admin-card">
          <h2 className="h4">Price and availability</h2>
          <Row label="Pricing" htmlFor="price_mode" e={e} field="price" hint="A price is shown only when fixed AND verified">
            <select id="price_mode" name="price_mode" className="select" defaultValue={e?.price.mode ?? "on_request"}>
              <option value="on_request">Price on request</option>
              <option value="fixed">Fixed price</option>
            </select>
          </Row>
          <Row label="Price (EUR)" htmlFor="price_eur" e={e} hint="Leave empty for on request">
            <input id="price_eur" name="price_eur" className="input" inputMode="decimal" defaultValue={e?.price.amountEur ?? ""} />
          </Row>
          <Row label="VAT" htmlFor="vat_included" e={e} field="vat">
            <div className="grid gap-2 sm:grid-cols-2">
              <select id="vat_included" name="vat_included" className="select" defaultValue={e?.price.vatIncluded == null ? "" : e.price.vatIncluded ? "yes" : "no"}>
                <option value="">Not stated</option>
                <option value="yes">Price includes VAT</option>
                <option value="no">Price excludes VAT</option>
              </select>
              <input
                name="vat_rate"
                className="input"
                inputMode="decimal"
                placeholder="Rate, e.g. 23"
                aria-label="VAT rate in percent"
                defaultValue={e?.price.vatRate != null ? Math.round(e.price.vatRate * 10000) / 100 : ""}
              />
            </div>
          </Row>
          <Row label="Stock status" htmlFor="stock_status" e={e}>
            <select id="stock_status" name="stock_status" className="select" defaultValue={e?.stockStatus ?? "on_request"}>
              {STOCK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {label(s)}
                </option>
              ))}
            </select>
          </Row>
          <Row label="Reservable" htmlFor="reservable" e={e} hint="48-hour holds; also needs RESERVATIONS_ENABLED">
            <label className="check" style={{ paddingTop: 12 }}>
              <input id="reservable" name="reservable" type="checkbox" defaultChecked={e?.reservable ?? false} />
              <span>Offer a binding hold on this listing when it is available and its price is verified</span>
            </label>
          </Row>
          <Row label="Featured order" htmlFor="featured" e={e} hint="1 = first on the homepage; empty = not featured">
            <input id="featured" name="featured" className="input" inputMode="numeric" defaultValue={e?.featured ?? ""} />
          </Row>
        </section>

        <section className="admin-card" id="pricing">
          <h2 className="h4">Public starting price</h2>
          <p className="muted prose-sm">
            Shown to every visitor as “Starting from …” wherever this listing appears, unless a verified fixed price replaces it. Saving an amount here approves it. The supplier
            cost and notes are private and never leave the admin. Bulk changes and imports live under{" "}
            <a className="link" href="/admin/pricing">
              Pricing
            </a>
            .
          </p>
          <Row label="Public starting price (€)" htmlFor="starting_price_eur" e={e} hint="Empty = not advertised; visitors then see “price on request”">
            <input id="starting_price_eur" name="starting_price_eur" className="input" inputMode="decimal" defaultValue={eurOf(e?.pricing.startingPriceCents)} />
          </Row>
          <Row label="Supplier cost (€)" htmlFor="supplier_cost_eur" e={e} hint="Private: what the supplier asks us">
            <input id="supplier_cost_eur" name="supplier_cost_eur" className="input" inputMode="decimal" defaultValue={eurOf(e?.pricing.supplierCostCents)} />
          </Row>
          <Row label="Preferred supplier" htmlFor="preferred_supplier" e={e}>
            <select id="preferred_supplier" name="preferred_supplier" className="select" defaultValue={e?.pricing.preferredSupplierId ?? ""}>
              <option value="">None</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.active ? "" : " (inactive)"}
                </option>
              ))}
            </select>
          </Row>
          <Row label="Pricing notes" htmlFor="pricing_notes" e={e} hint="Private">
            <textarea id="pricing_notes" name="pricing_notes" className="input" rows={2} defaultValue={e?.pricing.notes ?? ""} />
          </Row>
          {e?.pricing.startingUpdatedAt && (
            <p className="muted prose-sm">
              Starting price last set {e.pricing.startingUpdatedAt.slice(0, 10)} by {e.pricing.startingUpdatedBy ?? "—"}
              {e.pricing.startingSource ? ` (${e.pricing.startingSource})` : ""}.
            </p>
          )}
          {offers.length > 0 && (
            <div className="grid gap-2">
              <h3 className="label">Supplier offers</h3>
              <ul className="grid gap-1 prose-sm">
                {offers.map((o) => (
                  <li key={o.id}>
                    {o.supplierName}: {o.configuration !== "unspecified" ? `${label(o.configuration)}, ` : ""}
                    {label(o.condition)} — {o.costCents != null ? formatEur(o.costCents / 100) : "no amount"} · {label(o.status)}
                    {o.ambiguous ? " · check match" : ""}
                    {o.availability ? ` · ${o.availability}` : ""}
                  </li>
                ))}
              </ul>
              <p className="prose-sm">
                <a className="link" href={`/admin/pricing/offers?engine=${e?.id ?? ""}`}>
                  Review these offers
                </a>
              </p>
            </div>
          )}
          {history.length > 0 && (
            <details>
              <summary className="label">Price history ({history.length})</summary>
              <ul className="grid gap-1 prose-sm" style={{ marginTop: 8 }}>
                {history.map((h, i) => (
                  <li key={i}>
                    <span className="tnum">{h.at.slice(0, 16).replace("T", " ")}</span> · {h.actor} · {historyLine(h)}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>

        <section className="admin-card">
          <h2 className="h4">Donor vehicle, inspection and documents</h2>
          <Row label="Donor vehicle" htmlFor="donor_make" e={e} field="donor">
            <div className="grid gap-2 sm:grid-cols-4">
              <input id="donor_make" name="donor_make" className="input" placeholder="Make" defaultValue={e?.donor?.make ?? ""} aria-label="Donor make" />
              <input name="donor_model" className="input" placeholder="Model" defaultValue={e?.donor?.model ?? ""} aria-label="Donor model" />
              <input name="donor_year" className="input" placeholder="Year" inputMode="numeric" defaultValue={e?.donor?.year ?? ""} aria-label="Donor year" />
              <input name="donor_vin" className="input input--mono" placeholder="VIN last 6" defaultValue={e?.donor?.vinLast6 ?? ""} aria-label="Donor VIN, last six" />
            </div>
          </Row>
          <Row label="Compression (bar)" htmlFor="insp_compression" e={e} field="inspection" hint="Measured values per cylinder, comma separated">
            <div className="grid gap-2">
              <input id="insp_compression" name="insp_compression" className="input input--mono" defaultValue={e?.inspection?.compressionBar.join(", ") ?? ""} />
              <div className="grid gap-2 sm:grid-cols-3">
                <input name="insp_spec_min" className="input" placeholder="Spec min" defaultValue={e?.inspection?.specMinBar ?? ""} aria-label="Specification minimum, bar" />
                <input
                  name="insp_spec_nominal"
                  className="input"
                  placeholder="Spec nominal"
                  defaultValue={e?.inspection?.specNominalBar ?? ""}
                  aria-label="Specification nominal, bar"
                />
                <input name="insp_date" type="date" className="input" defaultValue={e?.inspection?.measuredAt?.slice(0, 10) ?? ""} aria-label="Measured on" />
              </div>
            </div>
          </Row>
          <Row label="Checks" htmlFor="insp_checks" e={e} hint="One per line: pass | Label | note  or  note | Label | note">
            <textarea
              id="insp_checks"
              name="insp_checks"
              className="textarea input--mono"
              style={{ textTransform: "none" }}
              defaultValue={e?.inspection?.checks.map((c) => `${c.pass ? "pass" : "note"} | ${c.label}${c.note ? ` | ${c.note}` : ""}`).join("\n") ?? ""}
            />
          </Row>
          <Row label="Documents" htmlFor="documents" e={e} hint="One per line: Label | kind | URL | status. Only verified documents are public.">
            <textarea
              id="documents"
              name="documents"
              className="textarea"
              defaultValue={e?.documents.map((d) => [d.label, d.kind, d.url ?? "", d.status].join(" | ")).join("\n") ?? ""}
            />
          </Row>
        </section>

        <section className="admin-card">
          <h2 className="h4">Fitment</h2>
          <div className="grid gap-3 md:grid-cols-[200px_1fr_170px] md:gap-4" style={{ paddingTop: 8 }}>
            <p className="prose-sm">Every line has its own status. Final fitment is always confirmed by VIN.</p>
            <div />
            <StatusSelect e={e} field="fitment" />
          </div>
          <div className="table-scroll">
            <table className="data-table" style={{ minWidth: 760 }}>
              <thead>
                <tr>
                  <th>Make</th>
                  <th>Model</th>
                  <th>From</th>
                  <th>To</th>
                  <th>Note</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {fits.map((f, i) => (
                  <tr key={i}>
                    <td>
                      <input name={`fit_make_${i}`} className="input" defaultValue={f?.make ?? ""} aria-label={`Fitment ${i + 1} make`} />
                    </td>
                    <td>
                      <input name={`fit_model_${i}`} className="input" defaultValue={f?.model ?? ""} aria-label={`Fitment ${i + 1} model`} />
                    </td>
                    <td>
                      <input
                        name={`fit_from_${i}`}
                        className="input"
                        inputMode="numeric"
                        defaultValue={f?.yearFrom ?? ""}
                        aria-label={`Fitment ${i + 1} from year`}
                        style={{ width: 90 }}
                      />
                    </td>
                    <td>
                      <input
                        name={`fit_to_${i}`}
                        className="input"
                        inputMode="numeric"
                        defaultValue={f?.yearTo ?? ""}
                        aria-label={`Fitment ${i + 1} to year`}
                        style={{ width: 90 }}
                      />
                    </td>
                    <td>
                      <input name={`fit_note_${i}`} className="input" defaultValue={f?.note ?? ""} aria-label={`Fitment ${i + 1} note`} />
                    </td>
                    <td>
                      <select name={`fit_status_${i}`} className="select vselect" defaultValue={f?.status ?? "pending"} aria-label={`Fitment ${i + 1} status`}>
                        {VERIFICATIONS.map((s) => (
                          <option key={s} value={s}>
                            {label(s)}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="prose-sm" style={{ marginTop: 8 }}>
            Clear make and model to remove a line. Save to get more empty lines.
          </p>
        </section>

        <section className="admin-card grid gap-4">
          <h2 className="h4">Review and notes</h2>
          {(e?.reviewFlags ?? []).length > 0 && (
            <ul className="grid gap-2">
              {e!.reviewFlags.map((f, i) => (
                <li key={i} className="flag">
                  <span className="label">{f.field}</span>
                  <span>{f.message}</span>
                  <label className="check" style={{ marginTop: 6 }}>
                    <input type="checkbox" name={`flag_resolve_${i}`} />
                    <span>Resolved: remove this flag on save</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <div className="grid gap-2 sm:grid-cols-[200px_1fr]">
            <div className="field">
              <label htmlFor="flag_field">Raise a flag on</label>
              <input id="flag_field" name="flag_field" className="input" placeholder="e.g. fitment" />
            </div>
            <div className="field">
              <label htmlFor="flag_new">What needs checking</label>
              <input id="flag_new" name="flag_new" className="input" placeholder="Confirm GT 43 fitment against EPC" />
            </div>
          </div>
          <div className="field">
            <label htmlFor="client_notes">Supplier notes (internal)</label>
            <textarea id="client_notes" name="client_notes" className="textarea" defaultValue={e?.clientNotes ?? ""} />
          </div>
          <div className="field">
            <label htmlFor="internal_notes">Internal notes</label>
            <textarea id="internal_notes" name="internal_notes" className="textarea" defaultValue={e?.internalNotes ?? ""} />
          </div>
          <label className="check">
            <input type="checkbox" name="is_example" defaultChecked={e?.isExample ?? false} />
            <span>Example record (invented data): never published</span>
          </label>
        </section>

        <section className="admin-card flex flex-wrap items-center justify-between gap-4" style={{ position: "sticky", bottom: 0, zIndex: 5 }}>
          <div className="flex items-center gap-3">
            <label htmlFor="publication" className="h4">
              Publication
            </label>
            <select id="publication" name="publication" className="select" defaultValue={e?.publication ?? "draft"} style={{ width: "auto" }}>
              {PUBLICATIONS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn btn--secondary" type="submit" name="intent" value="draft">
              Save as draft
            </button>
            <button className="btn btn--secondary" type="submit" name="intent" value="save">
              Save
            </button>
            <button className="btn" type="submit" name="intent" value="publish">
              Save and publish
            </button>
          </div>
        </section>
      </form>

      {e && <PhotosPanel e={e} />}

      {e && (
        <section className="admin-card grid gap-3">
          <h2 className="h4">Delete this listing</h2>
          <p className="prose-sm">
            This removes the listing, its photos and fitment lines for good. Enquiries about it are kept. To take it off the site but keep it, unpublish or mark it sold instead.
          </p>
          <form action={deleteEngineAction} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={e.id} />
            <div className="field">
              <label htmlFor="confirm">Type {e.id} to confirm</label>
              <input id="confirm" name="confirm" className="input input--mono" autoComplete="off" />
            </div>
            <button className="btn btn--secondary" type="submit" style={{ color: "var(--alert)", borderColor: "var(--alert)" }}>
              Delete permanently
            </button>
          </form>
        </section>
      )}
    </div>
  );
}

function PhotosPanel({ e }: { e: Engine }) {
  return (
    <section className="admin-card grid gap-4" id="photos">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="h4">Photographs ({e.photos.length})</h2>
          <p className="prose-sm">The first photograph is the cover. Only real photographs of this item. Alt text says what is visible.</p>
        </div>
      </div>
      <form action={uploadPhotosAction} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <input type="hidden" name="id" value={e.id} />
        <div className="field">
          <label htmlFor="photos-input">Add photographs</label>
          <input
            id="photos-input"
            name="photos"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/avif"
            multiple
            className="input"
            style={{ paddingTop: 10 }}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="photos-alt">Alt text for these</label>
          <input id="photos-alt" name="alt" className="input" placeholder={`${e.manufacturer} ${e.code} from the …`} />
        </div>
        <button className="btn" type="submit">
          Upload
        </button>
      </form>
      {e.photos.length === 0 ? (
        <p className="muted">No photographs yet. The public page shows “Photography on request”.</p>
      ) : (
        <ol className="grid gap-3">
          {e.photos.map((p, i) => (
            <li key={p.id} className="grid gap-3 border-t border-[var(--line)] pt-3 sm:grid-cols-[120px_1fr]">
              <div style={{ position: "relative", aspectRatio: "4 / 3", background: "#f3f3f1" }}>
                <Image src={p.url} alt="" fill sizes="120px" style={{ objectFit: "contain" }} />
              </div>
              <form action={photoAction} className="grid gap-2">
                <input type="hidden" name="id" value={e.id} />
                <input type="hidden" name="photo" value={p.id} />
                <div className="grid gap-2 md:grid-cols-[1fr_160px]">
                  <input name="alt" className="input" defaultValue={p.alt} aria-label={`Alt text for photo ${i + 1}`} />
                  <select name="role" className="select" defaultValue={p.role} aria-label={`Role of photo ${i + 1}`}>
                    <option value="view">view</option>
                    <option value="identification">identification</option>
                    <option value="detail">detail</option>
                  </select>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button className="btn btn--sm" name="op" value="save">
                    Save text
                  </button>
                  <button className="btn btn--secondary btn--sm" name="op" value="up" disabled={i === 0} aria-label={`Move photo ${i + 1} up`}>
                    ↑
                  </button>
                  <button className="btn btn--secondary btn--sm" name="op" value="down" disabled={i === e.photos.length - 1} aria-label={`Move photo ${i + 1} down`}>
                    ↓
                  </button>
                  <button className="btn btn--secondary btn--sm" name="op" value="remove" style={{ color: "var(--alert)" }}>
                    Remove
                  </button>
                </div>
              </form>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
