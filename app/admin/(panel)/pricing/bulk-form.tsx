"use client";

import { useActionState } from "react";
import { bulkPriceAction, type BulkState } from "../../pricing-actions";
import { BULK_OP_LABEL, BULK_OPS } from "@/lib/inventory/pricing-rules.mjs";

const eur = (cents: number | null) => (cents == null ? "—" : new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" }).format(cents / 100));

/**
 * Wraps the pricing table so its tick boxes belong to this form. Two steps, always: "Preview" shows each
 * ticked listing's current and proposed starting price and writes nothing; "Apply" confirms that plan.
 * The server recomputes every amount at apply time, so nothing is written from a stale preview.
 */
export function BulkPriceForm({ children, mayEdit }: { children: React.ReactNode; mayEdit: boolean }) {
  const [state, action, pending] = useActionState<BulkState, FormData>(bulkPriceAction, {});
  const previewed = state.rows && !state.applied;
  const problems = state.rows?.filter((r) => r.problem) ?? [];
  const unchanged = state.rows?.filter((r) => !r.problem && (r.newCents == null || r.newCents === r.oldCents)) ?? [];

  return (
    <form action={action} className="grid gap-3">
      {mayEdit && (
        <div className="bulk-bar" role="group" aria-label="Change the ticked listings' starting prices">
          <div className="field">
            <label htmlFor="bulk-price-op">With the ticked listings</label>
            <select id="bulk-price-op" name="op" className="select" defaultValue={state.op ?? "increase_pct"}>
              {BULK_OPS.map((op) => (
                <option key={op} value={op}>
                  {BULK_OP_LABEL[op]}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="bulk-price-value">Number (% or €)</label>
            <input id="bulk-price-value" name="value" className="input" inputMode="decimal" defaultValue={state.value ?? ""} style={{ width: 120 }} />
          </div>
          <button className="btn btn--sm" type="submit" name="step" value="preview" aria-disabled={pending || undefined}>
            {pending && !previewed ? "Working it out" : "Preview the change"}
          </button>
          <p className="muted prose-sm">Nothing changes until you confirm the preview. Every change lands in the audit log with the old and the new amount.</p>
        </div>
      )}

      {state.error && (
        <p className="notice notice--warn" role="alert">
          <span style={{ gridColumn: "1 / -1" }}>{state.error}</span>
        </p>
      )}

      {state.applied && (
        <p className="notice notice--ok" role="status" data-testid="bulk-price-done">
          <span style={{ gridColumn: "1 / -1" }}>
            <strong>
              {state.changed} starting price{state.changed === 1 ? "" : "s"} changed.
            </strong>{" "}
            The new amounts are live on the site. Reload the page to see them in the table.
          </span>
        </p>
      )}

      {previewed && (
        <section className="admin-card grid gap-3" aria-labelledby="bulk-preview-h" data-testid="bulk-price-preview">
          <h2 className="h4" id="bulk-preview-h">
            Check, then apply
          </h2>
          <p role="status">
            <strong>
              {state.changed} starting price{state.changed === 1 ? "" : "s"} would change.
            </strong>{" "}
            {problems.length > 0 &&
              `${problems.length} ticked listing${problems.length === 1 ? "" : "s"} cannot be changed and ${problems.length === 1 ? "is" : "are"} left alone. `}
            {unchanged.length > 0 && `${unchanged.length} would stay as ${unchanged.length === 1 ? "it is" : "they are"}.`}
          </p>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Listing</th>
                  <th scope="col" className="num">
                    Now
                  </th>
                  <th scope="col" className="num">
                    Proposed
                  </th>
                  <th scope="col" className="num">
                    Difference
                  </th>
                  <th scope="col">Note</th>
                </tr>
              </thead>
              <tbody>
                {state.rows!.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <span className="mono">{r.id}</span> {r.label}
                    </td>
                    <td className="tnum num">{eur(r.oldCents)}</td>
                    <td className="tnum num">{r.problem ? "—" : eur(r.newCents)}</td>
                    <td className="tnum num">{r.problem || r.newCents == null ? "—" : eur(r.newCents - (r.oldCents ?? 0))}</td>
                    <td className="prose-sm">{r.problem ?? (r.newCents === r.oldCents ? "no change" : "")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap gap-2">
            {/* The same selection, operation and value travel to the apply step. */}
            {state.ids!.map((id) => (
              <input key={id} type="hidden" name="ids" value={id} />
            ))}
            <input type="hidden" name="op" value={state.op} />
            <input type="hidden" name="value" value={state.value} />
            <button className="btn" type="submit" name="step" value="apply" aria-disabled={pending || undefined} data-testid="bulk-price-apply">
              {pending ? "Applying" : `Apply: change ${state.changed} starting price${state.changed === 1 ? "" : "s"}`}
            </button>
            <button className="btn btn--secondary" type="submit" name="step" value="preview" formNoValidate>
              Recalculate
            </button>
          </div>
        </section>
      )}

      {children}
    </form>
  );
}
