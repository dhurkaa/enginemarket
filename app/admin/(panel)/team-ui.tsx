import { Close } from "@/components/icons";
import { formatDateTime } from "@/lib/format";
import type { SavedFilter, FilterScope } from "@/lib/admin/saved-filters";
import type { Staff } from "@/lib/admin/team";
import type { TimelineItem } from "@/lib/admin/timeline";
import { assignAction, deleteViewAction, saveViewAction } from "../team-actions";

// Pieces the admin's lists and records share: saved views, the record's timeline, who it belongs to.

const LIST_PATH: Record<FilterScope, string> = { inventory: "/admin/inventory", orders: "/admin/orders", leads: "/admin/leads" };
const VIEW_FLASH: Record<string, { text: string; ok: boolean }> = {
  saved: { text: "View saved.", ok: true },
  removed: { text: "View removed.", ok: true },
  empty: { text: "Nothing to save: choose a filter first, then save the view.", ok: false },
  name: { text: "Give the view a name.", ok: false },
  full: { text: "You have 20 saved views for this list. Remove one first.", ok: false },
};

/**
 * A member of staff's own saved views of one list, and the form to save the one on screen.
 * `query` is the list's current filters as a query string.
 */
export function SavedViews({ scope, query, views, flash }: { scope: FilterScope; query: string; views: SavedFilter[]; flash?: string }) {
  const note = flash ? VIEW_FLASH[flash] : undefined;
  return (
    <section className="saved-views" aria-label="Saved views">
      {note && (
        <p className={`notice${note.ok ? " notice--ok" : " notice--warn"}`} role="status">
          <span style={{ gridColumn: "1 / -1" }}>{note.text}</span>
        </p>
      )}
      <div className="saved-views__row">
        <span className="label">My views</span>
        {views.length === 0 ? (
          <span className="muted saved-views__none">None yet. Set the filters you use often, then save them under a name.</span>
        ) : (
          <ul>
            {views.map((v) => (
              <li key={v.id}>
                <a href={`${LIST_PATH[scope]}?${v.query}`} aria-current={v.query === query ? "true" : undefined}>
                  {v.name}
                </a>
                <form action={deleteViewAction}>
                  <input type="hidden" name="scope" value={scope} />
                  <input type="hidden" name="id" value={v.id} />
                  <input type="hidden" name="query" value={query} />
                  <button type="submit" aria-label={`Remove the view ${v.name}`} title="Remove this view">
                    <Close size={12} />
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
        <details className="saved-views__save">
          <summary>Save this view</summary>
          <form action={saveViewAction}>
            <input type="hidden" name="scope" value={scope} />
            <input type="hidden" name="query" value={query} />
            <label htmlFor={`view-name-${scope}`}>Name of the view</label>
            <input id={`view-name-${scope}`} name="name" className="input" maxLength={40} required placeholder="e.g. Published, no price" />
            <button className="btn btn--sm" type="submit">
              Save
            </button>
          </form>
        </details>
      </div>
    </section>
  );
}

const DOT: Record<TimelineItem["tone"], string> = { plain: "", ok: " timeline__item--ok", warn: " timeline__item--warn", alert: " timeline__item--alert" };

/** Everything that happened to a record, oldest first, newest at the bottom where the next step is written. */
export function Timeline({ items, empty }: { items: TimelineItem[]; empty: string }) {
  if (!items.length) return <p className="muted prose-sm">{empty}</p>;
  return (
    <ol className="timeline">
      {items.map((it, i) => (
        <li key={i} className={`timeline__item${DOT[it.tone]}`} data-kind={it.kind}>
          <p className="timeline__when tnum">
            <time dateTime={it.at}>{formatDateTime(it.at)}</time>
            {it.actor && <span> · {it.actor}</span>}
          </p>
          <p className="timeline__what">
            <b>{it.title}</b>
            {it.detail && <span className="timeline__detail"> · {it.detail}</span>}
          </p>
          {it.body && <p className="timeline__body">{it.body}</p>}
        </li>
      ))}
    </ol>
  );
}

/** Who a record belongs to. Shown to everyone who can read it; changed by those who may work on it. */
export function AssignCard({
  entity,
  id,
  assignedTo,
  staff,
  me,
  canWrite,
}: {
  entity: "order" | "lead";
  id: string;
  assignedTo: string | null;
  staff: Staff[];
  me: string;
  canWrite: boolean;
}) {
  const owner = staff.find((s) => s.id === assignedTo);
  const name = owner ? owner.name.trim() || owner.email : null;
  return (
    <section className="admin-card grid gap-3" aria-labelledby="assign-h" data-assigned={assignedTo ?? ""}>
      <h2 className="h4" id="assign-h">
        Assigned to
      </h2>
      <p>
        {name ? <b>{name}</b> : assignedTo ? <span className="muted">Someone who can no longer sign in</span> : <span className="muted">Nobody yet</span>}
        {assignedTo === me && <span className="muted"> (you)</span>}
      </p>
      {canWrite && (
        <div className="flex flex-wrap items-end gap-2">
          {assignedTo !== me && (
            <form action={assignAction}>
              <input type="hidden" name="entity" value={entity} />
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="to" value="me" />
              <button className="btn btn--sm" type="submit">
                Take it
              </button>
            </form>
          )}
          <form action={assignAction} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="entity" value={entity} />
            <input type="hidden" name="id" value={id} />
            <div className="field">
              <label htmlFor="assign-to">Give it to</label>
              <select id="assign-to" name="to" className="select" defaultValue={assignedTo ?? ""}>
                <option value="">Nobody</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name.trim() || s.email}
                  </option>
                ))}
              </select>
            </div>
            <button className="btn btn--secondary btn--sm" type="submit">
              Assign
            </button>
          </form>
        </div>
      )}
    </section>
  );
}

/** A list's "who" filter: everyone's records, mine, or nobody's. */
export function AssignedFilter({ value, staff }: { value: string; staff: Staff[] }) {
  return (
    <div className="field">
      <label htmlFor="assigned">Assigned to</label>
      <select id="assigned" name="assigned" className="select" defaultValue={value}>
        <option value="">Anyone</option>
        <option value="me">Me</option>
        <option value="none">Nobody</option>
        {staff.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name.trim() || s.email}
          </option>
        ))}
      </select>
    </div>
  );
}
