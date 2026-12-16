import { requirePermission } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatEur } from "@/lib/format";
import { getEngineForAdmin } from "@/lib/inventory/repo";
import { listOffers, listSuppliers, type OfferFilter } from "@/lib/inventory/pricing";
import { OFFER_STATUSES } from "@/lib/inventory/types";
import { offerStatusAction } from "../../../pricing-actions";
import { SelectAll } from "../../select-all";

export const metadata = { title: "Supplier offers" };

type Props = { searchParams: Promise<Record<string, string | undefined>> };

const label = (s: string) => s.replace(/_/g, " ");
const CHIP: Record<string, string> = { pending_review: "chip--warn", approved: "chip--ok", rejected: "chip--muted", superseded: "chip--muted" };

export default async function OffersPage({ searchParams }: Props) {
  const user = await requirePermission("inventory.read");
  const mayEdit = can(user.role, "inventory.publish");
  const sp = await searchParams;
  const filter: OfferFilter = {
    status: OFFER_STATUSES.includes(sp.status as never) ? (sp.status as OfferFilter["status"]) : undefined,
    supplierId: /^\d+$/.test(sp.supplier ?? "") ? Number(sp.supplier) : undefined,
    engineId: /^em-\d{4,9}$/.test(sp.engine ?? "") ? sp.engine : undefined,
    ambiguous: sp.ambiguous === "1",
  };
  const [offers, suppliers] = await Promise.all([listOffers(filter), listSuppliers()]);
  const engines = new Map<string, { code: string; manufacturer: string; starting: number | null } | null>();
  for (const o of offers.slice(0, 200)) {
    if (!engines.has(o.engineId)) {
      const e = await getEngineForAdmin(o.engineId);
      engines.set(o.engineId, e ? { code: e.code, manufacturer: e.manufacturer, starting: e.pricing.startingPriceCents } : null);
    }
  }
  const query = new URLSearchParams(
    Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string" && !["done", "op", "skipped", "error"].includes(e[0])),
  ).toString();

  return (
    <div className="grid gap-6">
      <div className="admin-head">
        <div>
          <p className="label">
            <a className="link" href="/admin/pricing">
              Pricing
            </a>{" "}
            / Offers
          </p>
          <h1 className="h2">
            {offers.length} supplier offer{offers.length === 1 ? "" : "s"}
          </h1>
          <p className="muted prose-sm">
            What suppliers ask us, per listing and configuration. Private: nothing here reaches the site. “Adopt” copies an offer&apos;s amount, unchanged, into the listing&apos;s
            public starting price and records who approved it — no margin is ever added on its own.
          </p>
        </div>
        <a className="btn btn--secondary" href="/admin/pricing/import">
          Import a price list
        </a>
      </div>

      {sp.done && (
        <p className="notice notice--ok" role="status" data-testid="offers-done">
          <span style={{ gridColumn: "1 / -1" }}>
            <strong>
              {sp.done} offer{sp.done === "1" ? "" : "s"} {sp.op === "adopt" ? "adopted as public starting prices" : sp.op === "approve" ? "approved" : "rejected"}.
            </strong>
          </span>
        </p>
      )}
      {sp.skipped && (
        <p className="notice notice--warn" role="status">
          <span style={{ gridColumn: "1 / -1" }}>Not adopted: {sp.skipped}</span>
        </p>
      )}
      {sp.error && (
        <p className="notice notice--warn" role="alert">
          <span style={{ gridColumn: "1 / -1" }}>{sp.error}</span>
        </p>
      )}

      <form className="admin-card flex flex-wrap items-end gap-3" method="get">
        <div className="field">
          <label htmlFor="status">Status</label>
          <select id="status" name="status" className="select" defaultValue={filter.status ?? ""}>
            <option value="">All</option>
            {OFFER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {label(s)}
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
          <input type="checkbox" name="ambiguous" value="1" defaultChecked={filter.ambiguous} />
          <span>Needs a match check</span>
        </label>
        {filter.engineId && <input type="hidden" name="engine" value={filter.engineId} />}
        <button className="btn" type="submit">
          Filter
        </button>
      </form>

      {offers.length === 0 ? (
        <div className="admin-card">
          <p>
            <strong>No offers match.</strong> Import a supplier price list to file offers for review.
          </p>
        </div>
      ) : (
        <form action={offerStatusAction} className="grid gap-3">
          <input type="hidden" name="query" value={query} />
          {mayEdit && (
            <div className="bulk-bar" role="group" aria-label="Change the ticked offers">
              <SelectAll name="offer_ids" label="Tick every offer on this page" />
              <div className="field">
                <label htmlFor="offers-op">With the ticked offers</label>
                <select id="offers-op" name="op" className="select" defaultValue="approve">
                  <option value="approve">Approve (keep as reference)</option>
                  <option value="adopt">Adopt as public starting price</option>
                  <option value="reject">Reject</option>
                </select>
              </div>
              <label className="check">
                <input type="checkbox" name="overwrite" />
                <span>When adopting, replace an existing starting price</span>
              </label>
              <button className="btn btn--sm" type="submit">
                Apply
              </button>
              <p className="muted prose-sm">Adopting copies the supplier&apos;s amount as the advertised “Starting from” price. Adjust amounts afterwards under Pricing.</p>
            </div>
          )}
          <div className="admin-card table-scroll" style={{ padding: 0 }}>
            <table className="data-table data-table--stack">
              <thead>
                <tr>
                  {mayEdit && (
                    <th scope="col">
                      <span className="sr-only">Tick</span>
                    </th>
                  )}
                  <th scope="col">Listing</th>
                  <th scope="col">Supplier</th>
                  <th scope="col">Configuration</th>
                  <th scope="col" className="num">
                    Cost
                  </th>
                  <th scope="col" className="num">
                    Current starting price
                  </th>
                  <th scope="col">Availability</th>
                  <th scope="col">Status</th>
                  <th scope="col">Source</th>
                </tr>
              </thead>
              <tbody>
                {offers.map((o) => {
                  const e = engines.get(o.engineId);
                  return (
                    <tr key={o.id}>
                      {mayEdit && (
                        <td data-label="Tick">
                          <input type="checkbox" name="offer_ids" value={o.id} aria-label={`Tick offer ${o.id}`} />
                        </td>
                      )}
                      <td data-label="Listing">
                        <a className="link mono" href={`/admin/inventory/${o.engineId}#pricing`}>
                          {o.engineId}
                        </a>
                        {e && (
                          <span className="code" style={{ display: "block" }}>
                            {e.manufacturer} {e.code}
                          </span>
                        )}
                      </td>
                      <td data-label="Supplier">{o.supplierName}</td>
                      <td data-label="Configuration">
                        {o.configuration !== "unspecified" ? label(o.configuration) : "—"}
                        {o.condition !== "unknown" && <span className="muted"> · {o.condition}</span>}
                      </td>
                      <td data-label="Cost" className="tnum num">
                        {o.costCents != null ? formatEur(o.costCents / 100) : "—"}
                      </td>
                      <td data-label="Current starting price" className="tnum num">
                        {e?.starting != null ? formatEur(e.starting / 100) : <span className="muted">none</span>}
                      </td>
                      <td data-label="Availability" className="prose-sm">
                        {o.availability ?? "—"}
                      </td>
                      <td data-label="Status">
                        <span className={`chip ${CHIP[o.status]}`}>{label(o.status)}</span>
                        {o.ambiguous && (
                          <span className="chip chip--alert" style={{ marginLeft: 6 }} title={o.reviewNote ?? ""}>
                            check match
                          </span>
                        )}
                      </td>
                      <td data-label="Source" className="prose-sm">
                        {[o.source, o.sourceRef].filter(Boolean).join(", ") || "—"}
                        {o.reviewNote && <span style={{ display: "block" }}>{o.reviewNote}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </form>
      )}
    </div>
  );
}
