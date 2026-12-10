import { requirePermission } from "@/lib/auth";
import { ImportForm } from "./import-form";

export const metadata = { title: "Import prices" };

export default async function ImportPage() {
  await requirePermission("inventory.write");
  return (
    <div className="grid gap-6">
      <div className="admin-head">
        <div>
          <p className="label">
            <a className="link" href="/admin/inventory">
              Inventory
            </a>{" "}
            / Import
          </p>
          <h1 className="h2">Import prices from a sheet</h1>
        </div>
        <a className="btn btn--secondary" href="/admin/inventory/export?publication=published" download>
          Export the published listings
        </a>
      </div>
      <section className="admin-card grid gap-2 prose-sm">
        <h2 className="h4">What a sheet does</h2>
        <p>
          One row per listing. A row with a price gives its listing that price as <strong>verified</strong>, with the VAT you state, and marks it <strong>in stock</strong>: from
          then on the price is shown on the site and, where ordering is on, the listing can be ordered at it.
        </p>
        <ul className="grid gap-1" style={{ listStyle: "disc", paddingLeft: 18 }}>
          <li>Only published, real listings can be priced. Drafts, archived listings and example records are left alone.</li>
          <li>A row needs all of: a price above 0, “yes” in in_stock, “yes” or “no” in vat_included, and a VAT rate such as 23.</li>
          <li>A row without a price changes nothing: the listing stays “price on request”.</li>
          <li>A unit that is reserved or sold is not changed from a sheet.</li>
          <li>You see every row&apos;s effect before anything is written. Every change is recorded in the audit log with the old and the new price.</li>
        </ul>
      </section>
      <ImportForm />
    </div>
  );
}
