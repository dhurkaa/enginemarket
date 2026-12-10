"use client";

import { useActionState } from "react";
import { importSheetAction, type ImportState } from "../../../team-actions";

const OUTCOME: Record<string, { label: string; chip: string }> = {
  change: { label: "will change", chip: "chip--ok" },
  empty: { label: "no price", chip: "chip--muted" },
  refused: { label: "not changed", chip: "chip--warn" },
};

/**
 * Two steps. First the sheet is read and every row's effect is shown; nothing is written. Then, on "Apply",
 * the same text is read again and the good rows are written, all or none.
 */
export function ImportForm() {
  const [state, action, pending] = useActionState<ImportState, FormData>(importSheetAction, {});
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
          <h2 className="h4">1. Choose the sheet</h2>
          <div className="field">
            <label htmlFor="file">CSV file</label>
            <input id="file" name="file" type="file" accept=".csv,text/csv,text/plain" className="input" />
            <p className="field__hint">The file you exported and filled in. Semicolons, commas or tabs between columns all work.</p>
          </div>
          <div className="field">
            <label htmlFor="sheet">Or paste the sheet here</label>
            <textarea
              id="sheet"
              name="sheet"
              className="textarea input--mono"
              rows={6}
              placeholder={"id;price_eur;in_stock;vat_included;vat_rate_percent\nem-0001;4920;yes;yes;23"}
            />
          </div>
          <div>
            <button className="btn" type="submit" aria-disabled={pending || undefined}>
              {pending ? "Reading the sheet" : "Show what it would change"}
            </button>
          </div>
        </form>
      )}

      {r && (
        <section className="admin-card grid gap-4" aria-labelledby="import-result-h" data-testid="import-result">
          <h2 className="h4" id="import-result-h">
            {applied ? "Done" : "2. Check, then apply"}
          </h2>
          <p role="status">
            <strong>
              {applied
                ? `${r.changes} listing${r.changes === 1 ? " now has" : "s now have"} a verified price and ${r.changes === 1 ? "is" : "are"} in stock.`
                : `${r.changes} listing${r.changes === 1 ? "" : "s"} would get a price.`}
            </strong>{" "}
            {r.refused > 0 &&
              `${r.refused} row${r.refused === 1 ? " has" : "s have"} a problem and ${r.refused === 1 ? "is" : "are"} left as ${r.refused === 1 ? "it is" : "they are"}. `}
            {r.empty > 0 && `${r.empty} row${r.empty === 1 ? " has" : "s have"} no price and ${r.empty === 1 ? "stays" : "stay"} “price on request”.`}
          </p>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Listing</th>
                  <th scope="col">Outcome</th>
                  <th scope="col">What the sheet says</th>
                </tr>
              </thead>
              <tbody>
                {r.lines.map((l, i) => (
                  <tr key={i}>
                    <td className="mono">{l.id}</td>
                    <td>
                      <span className={`chip ${OUTCOME[l.outcome].chip}`}>{applied && l.outcome === "change" ? "changed" : OUTCOME[l.outcome].label}</span>
                    </td>
                    <td className="prose-sm">{l.text}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {applied ? (
            <div className="flex flex-wrap gap-2">
              <a className="btn" href="/admin/inventory?sort=updated&dir=desc">
                See the changed listings
              </a>
              <a className="btn btn--secondary" href="/admin/inventory/import">
                Import another sheet
              </a>
            </div>
          ) : (
            <form action={action} className="flex flex-wrap items-center gap-3">
              <input type="hidden" name="step" value="apply" />
              <input type="hidden" name="sheet" value={state.sheet ?? ""} />
              <button className="btn" type="submit" aria-disabled={pending || r.changes === 0 || undefined} onClick={(e) => (pending || r.changes === 0) && e.preventDefault()}>
                {pending ? "Applying" : `Apply ${r.changes} price${r.changes === 1 ? "" : "s"}`}
              </button>
              <a className="btn btn--secondary" href="/admin/inventory/import">
                Start again with another sheet
              </a>
              {r.changes === 0 && <span className="muted prose-sm">Nothing in this sheet can be applied.</span>}
            </form>
          )}
        </section>
      )}
    </div>
  );
}
