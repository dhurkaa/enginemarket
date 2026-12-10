import { requirePermission } from "@/lib/auth";
import Image from "next/image";
import { ADMIN_SORTS, getEngineForAdmin, pageEnginesForAdmin, type AdminListFilter, type AdminSort } from "@/lib/inventory/repo";
import { publishProblems } from "@/lib/inventory/rules";
import { PUBLICATIONS, STOCK_STATUSES } from "@/lib/inventory/types";
import { cleanQuery, listSavedFilters } from "@/lib/admin/saved-filters";
import { can } from "@/lib/permissions";
import { formatEur } from "@/lib/format";
import { bulkInventoryAction } from "../../team-actions";
import { SavedViews } from "../team-ui";
import { SelectAll } from "../select-all";

export const metadata = { title: "Inventory" };

type Props = { searchParams: Promise<Record<string, string | undefined>> };

const COLUMNS: { key: AdminSort | null; label: string; numeric?: boolean }[] = [
  { key: null, label: "Photo" },
  { key: "id", label: "ID" },
  { key: "code", label: "Code" },
  { key: "maker", label: "Maker" },
  { key: null, label: "Listing" },
  { key: "publication", label: "Publication" },
  { key: "stock", label: "Stock" },
  { key: "price", label: "Price", numeric: true },
  { key: "updated", label: "Changed" },
  { key: null, label: "Review" },
];
const BULK_WORD: Record<string, [string, string]> = { publish: ["published", "publish"], archive: ["archived", "archive"], unpublish: ["moved back to draft", "unpublish"] };

export default async function InventoryPage({ searchParams }: Props) {
  const user = await requirePermission("inventory.read");
  const sp = await searchParams;
  const sort = (sp.sort && sp.sort in ADMIN_SORTS ? sp.sort : "id") as AdminSort;
  const dir = sp.dir === "desc" ? "desc" : "asc";
  const filter: AdminListFilter = {
    q: sp.q?.trim().slice(0, 60) || undefined,
    publication: PUBLICATIONS.includes(sp.publication as never) ? sp.publication : undefined,
    stock: STOCK_STATUSES.includes(sp.stock as never) ? sp.stock : undefined,
    flagged: sp.flagged === "1",
    sort,
    dir,
  };
  const page = await pageEnginesForAdmin(filter, Number(sp.page) || 1);
  // The filters on screen as a query string: what a saved view stores and what every link on the page keeps.
  const query = cleanQuery("inventory", new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string")).toString());
  const views = await listSavedFilters(user.id, "inventory");
  const mayPublish = can(user.role, "inventory.publish");
  const mayWrite = can(user.role, "inventory.write");
  const filtered = Boolean(filter.q || filter.publication || filter.stock || filter.flagged);

  const link = (over: Record<string, string | null>) => {
    const q = new URLSearchParams(query);
    for (const [k, v] of Object.entries(over)) {
      if (v === null) q.delete(k);
      else q.set(k, v);
    }
    const s = q.toString();
    return s ? `/admin/inventory?${s}` : "/admin/inventory";
  };
  // Pressing a column orders by it; pressing it again turns the order round. A new order starts at page one.
  const sortLink = (key: AdminSort) => link({ sort: key, dir: sort === key && dir === "asc" ? "desc" : "asc", page: null });

  // After a bulk change: what was done, and which listings could not be published and why.
  const bulk = sp.bulk && BULK_WORD[sp.bulk] ? BULK_WORD[sp.bulk] : null;
  const blockedIds = (sp.blocked ?? "").split(",").filter((id) => /^em-\d{4,9}$/.test(id));
  const blocked = (await Promise.all(blockedIds.map((id) => getEngineForAdmin(id)))).filter((e) => e !== null).map((e) => ({ id: e.id, code: e.code, why: publishProblems(e) }));

  return (
    <div className="grid gap-6">
      <div className="admin-head">
        <div>
          <p className="label">Inventory</p>
          <h1 className="h2">
            {page.total} listing{page.total === 1 ? "" : "s"}
            {filtered ? " match" : ""}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <a className="btn btn--secondary" href={`/admin/inventory/export${query ? `?${query}` : ""}`} download>
            Export CSV
          </a>
          {mayWrite && (
            <a className="btn btn--secondary" href="/admin/inventory/import">
              Import prices
            </a>
          )}
          {mayWrite && (
            <a className="btn" href="/admin/inventory/new">
              Add a listing
            </a>
          )}
        </div>
      </div>

      {sp.deleted && (
        <p className="notice notice--ok" role="status">
          <span style={{ gridColumn: "1 / -1" }}>The listing was deleted.</span>
        </p>
      )}
      {sp.bulk === "none" && (
        <p className="notice notice--warn" role="status">
          <span style={{ gridColumn: "1 / -1" }}>Nothing was ticked. Tick the listings to change, then choose what to do with them.</span>
        </p>
      )}
      {bulk && (
        <div className={`notice${blocked.length ? " notice--warn" : " notice--ok"}`} role="status" data-testid="bulk-result">
          <div style={{ gridColumn: "1 / -1" }} className="grid gap-2">
            <p>
              <strong>
                {sp.done ?? "0"} listing{sp.done === "1" ? "" : "s"} {bulk[0]}.
              </strong>
              {blocked.length > 0 &&
                ` ${blocked.length} could not be published and ${blocked.length === 1 ? "was" : "were"} left as ${blocked.length === 1 ? "it was" : "they were"}:`}
            </p>
            {blocked.length > 0 && (
              <ul className="grid gap-1 prose-sm">
                {blocked.map((b) => (
                  <li key={b.id}>
                    <a className="link mono" href={`/admin/inventory/${b.id}`}>
                      {b.id}
                    </a>{" "}
                    {b.code}: {b.why.join(" ") || "nothing stands in the way any more; try again."}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <SavedViews scope="inventory" query={query} views={views} flash={sp.view} />

      <form className="admin-card flex flex-wrap items-end gap-3" method="get">
        <div className="field">
          <label htmlFor="q">Search</label>
          <input id="q" name="q" className="input" defaultValue={sp.q ?? ""} placeholder="Code, maker or em-0001" />
        </div>
        <div className="field">
          <label htmlFor="publication">Publication</label>
          <select id="publication" name="publication" className="select" defaultValue={filter.publication ?? ""}>
            <option value="">All</option>
            {PUBLICATIONS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="stock">Stock</label>
          <select id="stock" name="stock" className="select" defaultValue={filter.stock ?? ""}>
            <option value="">All</option>
            {STOCK_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s.replace("_", " ")}
              </option>
            ))}
          </select>
        </div>
        <label className="check" style={{ alignSelf: "center" }}>
          <input type="checkbox" name="flagged" value="1" defaultChecked={sp.flagged === "1"} />
          <span>Needs review</span>
        </label>
        {sort !== "id" && <input type="hidden" name="sort" value={sort} />}
        {dir === "desc" && <input type="hidden" name="dir" value="desc" />}
        <button className="btn" type="submit">
          Filter
        </button>
        {filtered && (
          <a className="btn btn--secondary" href={link({ q: null, publication: null, stock: null, flagged: null, page: null })}>
            Clear filters
          </a>
        )}
      </form>

      {page.items.length === 0 ? (
        <div className="admin-card grid gap-2">
          <p>
            <strong>{filtered ? "No listing matches these filters." : "There are no listings yet."}</strong>
          </p>
          <p className="muted prose-sm">
            {filtered ? "Change or clear the filters above." : "Add the first one, or load the stock list with npm run db:seed."}{" "}
            {filtered && (
              <a className="link" href="/admin/inventory">
                Show every listing
              </a>
            )}
          </p>
        </div>
      ) : (
        <form action={bulkInventoryAction} className="grid gap-3">
          <input type="hidden" name="query" value={query} />
          {mayPublish && (
            <div className="bulk-bar" role="group" aria-label="Change the ticked listings">
              <SelectAll name="ids" label="Tick every listing on this page" />
              <div className="field">
                <label htmlFor="bulk-op">With the ticked listings</label>
                <select id="bulk-op" name="op" className="select" defaultValue="publish">
                  <option value="publish">Publish</option>
                  <option value="unpublish">Unpublish (back to draft)</option>
                  <option value="archive">Archive</option>
                </select>
              </div>
              <button className="btn btn--sm" type="submit">
                Apply
              </button>
              <p className="muted prose-sm">A listing that may not be published is left as it is and named afterwards. Nothing is deleted.</p>
            </div>
          )}
          <div className="admin-card table-scroll" style={{ padding: 0 }}>
            <table className="data-table data-table--stack">
              <thead>
                <tr>
                  {mayPublish && (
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
                {page.items.map((e) => {
                  const problems = publishProblems(e);
                  return (
                    <tr key={e.id}>
                      {mayPublish && (
                        <td data-label="Tick">
                          <input type="checkbox" name="ids" value={e.id} aria-label={`Tick ${e.id} ${e.code}`} />
                        </td>
                      )}
                      <td data-label="Photo" style={{ width: 72 }}>
                        <div style={{ position: "relative", width: 56, height: 42, background: "#f3f3f1" }}>
                          {e.photos[0] && <Image src={e.photos[0].url} alt="" fill sizes="56px" style={{ objectFit: "cover" }} />}
                        </div>
                      </td>
                      <td data-label="ID" className="mono">
                        <a className="link" href={`/admin/inventory/${e.id}`}>
                          {e.id}
                        </a>
                      </td>
                      <td data-label="Code" className="code">
                        {e.code}
                      </td>
                      <td data-label="Maker">{e.manufacturer}</td>
                      <td data-label="Listing">{e.listingKind.replace("_", " ")}</td>
                      <td data-label="Publication">
                        <span className={`chip ${e.publication === "published" ? "chip--ok" : e.publication === "review" ? "chip--warn" : "chip--muted"}`}>{e.publication}</span>
                        {e.isExample && (
                          <span className="chip chip--alert" style={{ marginLeft: 6 }}>
                            example
                          </span>
                        )}
                      </td>
                      <td data-label="Stock">{e.stockStatus.replace("_", " ")}</td>
                      <td data-label="Price" className="tnum num">
                        {e.price.mode === "fixed" && e.price.amountEur ? formatEur(e.price.amountEur) : <span className="muted">on request</span>}
                      </td>
                      <td data-label="Changed" className="tnum" style={{ whiteSpace: "nowrap" }}>
                        {e.updatedAt.slice(0, 10)}
                      </td>
                      <td data-label="Review" className="prose-sm">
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
        </form>
      )}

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
            Page {page.page} of {page.pages} · listings {(page.page - 1) * page.pageSize + 1}–{Math.min(page.page * page.pageSize, page.total)} of {page.total}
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
