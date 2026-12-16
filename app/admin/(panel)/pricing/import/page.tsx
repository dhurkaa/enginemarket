import { requirePermission } from "@/lib/auth";
import { listSuppliers } from "@/lib/inventory/pricing";
import { OfferImportForm } from "./import-form";

export const metadata = { title: "Import a supplier price list" };

export default async function OfferImportPage() {
  await requirePermission("inventory.write");
  const suppliers = (await listSuppliers(false)).map((s) => ({ id: s.id, name: s.name }));
  return (
    <div className="grid gap-6">
      <div className="admin-head">
        <div>
          <p className="label">
            <a className="link" href="/admin/pricing">
              Pricing
            </a>{" "}
            / Import
          </p>
          <h1 className="h2">Import a supplier price list</h1>
        </div>
      </div>
      <section className="admin-card grid gap-2 prose-sm">
        <h2 className="h4">What an import does</h2>
        <p>
          Each row becomes a <strong>supplier offer</strong>: the supplier, the listing it matches, the configuration (bare, complete, …), the condition and the cost. Offers wait
          for your review; <strong>nothing public changes</strong> until you adopt an offer, or set a starting price yourself, under Pricing.
        </p>
        <ul className="grid gap-1" style={{ listStyle: "disc", paddingLeft: 18 }}>
          <li>
            Columns: <code>engine_code</code> (or <code>id</code> for an exact listing), <code>cost_eur</code>, and optionally <code>configuration</code>, <code>condition</code>,{" "}
            <code>availability</code>, <code>notes</code>. Semicolons, commas or tabs all work.
          </li>
          <li>A code that matches several listings files an offer on each, flagged “check match” until you confirm the right one.</li>
          <li>A new figure supersedes the same supplier&apos;s earlier offer for the same listing, configuration and condition. Starting prices are never touched.</li>
          <li>Different configurations stay apart: a bare and a complete engine are never merged because they share a code.</li>
          <li>Rows that cannot be read are listed with the reason; nothing is guessed and no amount is invented.</li>
          <li>Working from a PDF price list? Save or copy its table as CSV first — the figures must come across exactly as the document states them.</li>
        </ul>
      </section>
      <OfferImportForm suppliers={suppliers} />
    </div>
  );
}
