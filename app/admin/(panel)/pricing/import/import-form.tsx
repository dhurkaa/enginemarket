"use client";

import { useActionState } from "react";
import { importOffersAction, type OfferImportState } from "../../../pricing-actions";

const OUTCOME: Record<string, { label: string; chip: string }> = {
  offer: { label: "offer", chip: "chip--ok" },
  refused: { label: "not read", chip: "chip--warn" },
};

/**
 * Two steps. First the supplier's list is read and every row's match is shown; nothing is written. Then,
 * on "File these offers", the same text is read again and the offers are created, awaiting review.
 */
export function OfferImportForm({ suppliers }: { suppliers: { id: number; name: string }[] }) {
  const [state, action, pending] = useActionState<OfferImportState, FormData>(importOffersAction, {});
  const r = state.result;
  const applied = r?.applied === true;

  return (
    <div className="grid gap-6">
      {state.error && (
        <p className="notice notice--warn" role="alert">
          <span style={{ gridColumn: "1 / -1" }}>{state.error}</span>
        </p>
      )}

      {!r && (
        <form action={action} className="admin-card grid gap-4">
          <input type="hidden" name="step" value="preview" />
          <h2 className="h4">1. Choose the supplier and the list</h2>
          <div className="field">
            <label htmlFor="imp-supplier">Supplier</label>
            <select id="imp-supplier" name="supplier" className="select" defaultValue={state.supplierId ?? ""} required>
              <option value="">Choose…</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <p className="field__hint">
              Missing?{" "}
              <a className="link" href="/admin/pricing/suppliers">
                Add the supplier first
              </a>
              .
            </p>
          </div>
          <div className="field">
            <label htmlFor="imp-source">Source document</label>
            <input id="imp-source" name="source" className="input" maxLength={200} placeholder="e.g. Engines_Price_List ENG16.09.2026.pdf" defaultValue={state.source ?? ""} />
            <p className="field__hint">Named on every offer, so a figure can always be traced to its document.</p>
          </div>
          <div className="field">
            <label htmlFor="imp-file">CSV file</label>
            <input id="imp-file" name="file" type="file" accept=".csv,text/csv,text/plain" className="input" />
          </div>
          <div className="field">
            <label htmlFor="imp-sheet">Or paste the list here</label>
            <textarea
              id="imp-sheet"
              name="sheet"
              className="textarea input--mono"
              rows={6}
              placeholder={"engine_code;configuration;condition;cost_eur;availability\nB58B30B;bare;new;9200;\nB58B30B;complete;new;10200;"}
            />
          </div>
          <div>
            <button className="btn" type="submit" aria-disabled={pending || undefined}>
              {pending ? "Reading the list" : "Show how it matches"}
            </button>
          </div>
        </form>
      )}

      {r && (
        <section className="admin-card grid gap-4" aria-labelledby="offer-import-h" data-testid="offer-import-result">
          <h2 className="h4" id="offer-import-h">
            {applied ? "Done" : "2. Check the matches, then file the offers"}
          </h2>
          <p role="status">
            <strong>
              {applied ? `${r.created} offer${r.created === 1 ? "" : "s"} filed for review.` : `${r.created} offer${r.created === 1 ? "" : "s"} would be filed for review.`}
            </strong>{" "}
            {r.superseded > 0 && `${r.superseded} earlier offer${r.superseded === 1 ? "" : "s"} from this supplier ${r.superseded === 1 ? "is" : "are"} marked superseded. `}
            {r.refused > 0 && `${r.refused} row${r.refused === 1 ? "" : "s"} could not be read and ${r.refused === 1 ? "is" : "are"} listed below. `}
            No public price changes: adopting an offer is a separate, deliberate step under{" "}
            <a className="link" href="/admin/pricing/offers?status=pending_review">
              Review offers
            </a>
            .
          </p>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Outcome</th>
                  <th scope="col">What the row says</th>
                </tr>
              </thead>
              <tbody>
                {r.lines.map((l, i) => (
                  <tr key={i}>
                    <td>
                      <span className={`chip ${OUTCOME[l.outcome]?.chip ?? "chip--muted"}`}>{OUTCOME[l.outcome]?.label ?? l.outcome}</span>
                    </td>
                    <td className="prose-sm">{l.text}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!applied && (
            <form action={action} className="flex flex-wrap gap-2">
              <input type="hidden" name="step" value="apply" />
              <input type="hidden" name="sheet" value={state.sheet ?? ""} />
              <input type="hidden" name="supplier" value={state.supplierId ?? ""} />
              <input type="hidden" name="source" value={state.source ?? ""} />
              <button className="btn" type="submit" aria-disabled={pending || undefined}>
                {pending ? "Filing" : `File ${r.created} offer${r.created === 1 ? "" : "s"} for review`}
              </button>
              <a className="btn btn--secondary" href="/admin/pricing/import">
                Start over
              </a>
            </form>
          )}
          {applied && (
            <div className="flex gap-2">
              <a className="btn" href="/admin/pricing/offers?status=pending_review">
                Review the offers
              </a>
              <a className="btn btn--secondary" href="/admin/pricing/import">
                Import another list
              </a>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
