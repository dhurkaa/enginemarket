import { requirePermission } from "@/lib/auth";
import Image from "next/image";
import { listEnginesForAdmin } from "@/lib/inventory/repo";
import { publishProblems } from "@/lib/inventory/rules";
import { PUBLICATIONS } from "@/lib/inventory/types";

export const metadata = { title: "Inventory" };

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export default async function InventoryPage({ searchParams }: Props) {
  await requirePermission("inventory.read");
  const sp = await searchParams;
  const engines = await listEnginesForAdmin({ q: sp.q?.slice(0, 60), publication: sp.publication, flagged: sp.flagged === "1" });
  return (
    <div className="grid gap-6">
      <div className="admin-head">
        <div>
          <p className="label">Inventory</p>
          <h1 className="h2">{engines.length} listings</h1>
        </div>
        <a className="btn" href="/admin/inventory/new">
          Add a listing
        </a>
      </div>
      {sp.deleted && (
        <p className="notice notice--ok" role="status">
          The listing was deleted.
        </p>
      )}
      <form className="admin-card flex flex-wrap items-end gap-3" method="get">
        <div className="field">
          <label htmlFor="q">Search</label>
          <input id="q" name="q" className="input" defaultValue={sp.q ?? ""} placeholder="Code, maker or em-0001" />
        </div>
        <div className="field">
          <label htmlFor="publication">Publication</label>
          <select id="publication" name="publication" className="select" defaultValue={sp.publication ?? ""}>
            <option value="">All</option>
            {PUBLICATIONS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>
        <label className="check" style={{ alignSelf: "center" }}>
          <input type="checkbox" name="flagged" value="1" defaultChecked={sp.flagged === "1"} />
          <span>Needs review</span>
        </label>
        <button className="btn" type="submit">
          Filter
        </button>
      </form>
      <div className="admin-card table-scroll" style={{ padding: 0 }}>
        <table className="data-table">
          <thead>
            <tr>
              <th>Photo</th>
              <th>ID</th>
              <th>Code</th>
              <th>Maker</th>
              <th>Listing</th>
              <th>Publication</th>
              <th>Stock</th>
              <th>Price</th>
              <th>Review</th>
            </tr>
          </thead>
          <tbody>
            {engines.map((e) => {
              const problems = publishProblems(e);
              return (
                <tr key={e.id}>
                  <td style={{ width: 72 }}>
                    <div style={{ position: "relative", width: 56, height: 42, background: "#f3f3f1" }}>
                      {e.photos[0] && <Image src={e.photos[0].url} alt="" fill sizes="56px" style={{ objectFit: "cover" }} />}
                    </div>
                  </td>
                  <td className="mono">
                    <a className="link" href={`/admin/inventory/${e.id}`}>
                      {e.id}
                    </a>
                  </td>
                  <td className="code">{e.code}</td>
                  <td>{e.manufacturer}</td>
                  <td>{e.listingKind.replace("_", " ")}</td>
                  <td>
                    <span className={`chip ${e.publication === "published" ? "chip--ok" : e.publication === "review" ? "chip--warn" : "chip--muted"}`}>{e.publication}</span>
                    {e.isExample && (
                      <span className="chip chip--alert" style={{ marginLeft: 6 }}>
                        example
                      </span>
                    )}
                  </td>
                  <td>{e.stockStatus.replace("_", " ")}</td>
                  <td className="tnum">{e.price.mode === "fixed" && e.price.amountEur ? `€${e.price.amountEur}` : "on request"}</td>
                  <td className="prose-sm">
                    {e.reviewFlags.length > 0 && (
                      <span className="chip chip--warn">
                        {e.reviewFlags.length} flag{e.reviewFlags.length > 1 ? "s" : ""}
                      </span>
                    )}{" "}
                    {e.publication !== "published" && problems.length > 0 && <span title={problems.join(" ")}>blocked</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
