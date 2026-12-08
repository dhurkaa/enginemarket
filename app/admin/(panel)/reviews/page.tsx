import { requirePermission } from "@/lib/auth";
import { listReviews, reviewCounts, REVIEW_STATUSES } from "@/lib/reviews/service";
import { formatDateTime } from "@/lib/format";
import { REJECT_REASONS } from "@/lib/validation";
import { reviewAction } from "../../review-actions";

export const metadata = { title: "Reviews" };
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

const LABEL: Record<string, string> = { pending: "to check", published: "published", rejected: "not published", withdrawn: "withdrawn by the buyer" };
const REASON: Record<string, string> = {
  personal_data: "Contains personal details (phone, address, someone else's name)",
  offensive: "Offensive or abusive language",
  unrelated: "Not about this order",
  customer_request: "The buyer asked us to remove it",
};

export default async function ReviewsPage({ searchParams }: Props) {
  await requirePermission("reviews.moderate");
  const sp = await searchParams;
  const status = (REVIEW_STATUSES as readonly string[]).includes(sp.status ?? "") ? sp.status! : "pending";
  const [reviews, counts] = await Promise.all([listReviews(status), reviewCounts()]);
  return (
    <div className="grid gap-6">
      <div className="admin-head">
        <div>
          <p className="label">Reviews</p>
          <h1 className="h2">
            {reviews.length} review{reviews.length === 1 ? "" : "s"} {LABEL[status]}
          </h1>
        </div>
        <a className="btn btn--secondary" href="/reviews">
          Public reviews page
        </a>
      </div>

      {sp.saved && (
        <p className="notice notice--ok" role="status">
          <span style={{ gridColumn: "1 / -1" }}>{sp.saved}</span>
        </p>
      )}
      {sp.error && (
        <p className="notice notice--alert" role="alert">
          <span style={{ gridColumn: "1 / -1" }}>{sp.error}</span>
        </p>
      )}

      <div className="status-grid">
        {REVIEW_STATUSES.map((s) => (
          <a key={s} href={`/admin/reviews?status=${s}`} aria-current={status === s ? "page" : undefined}>
            <span className="label">{LABEL[s]}</span>
            <b className="tnum">{counts[s] ?? 0}</b>
          </a>
        ))}
      </div>

      <p className="muted" style={{ maxWidth: "62em" }}>
        Buyers can review an order once it is marked delivered, from the link in their order email. Publish every review that keeps to the rules,
        including low ratings: the reviews page promises visitors that, and EU consumer law forbids showing only the good ones. Reply to a
        complaint by email or phone; the review stays.
      </p>

      {reviews.length === 0 ? (
        <div className="admin-card">
          <p className="muted">
            {status === "pending"
              ? "No reviews waiting. Reviews arrive after you mark an order delivered and the buyer writes one."
              : `No reviews ${LABEL[status]}.`}
          </p>
        </div>
      ) : (
        <ul className="grid gap-4" style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {reviews.map((r) => (
            <li key={r.id} className="admin-card grid gap-3" data-testid="admin-review">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p>
                  <b className="tnum" aria-label={`Rated ${r.rating} out of 5`}>
                    {"★".repeat(r.rating)}
                    <span className="muted">{"★".repeat(5 - r.rating)}</span>
                  </b>{" "}
                  · <b>{r.display_name}</b>, {r.country} · {r.engines}
                </p>
                <p className="muted tnum">
                  Order{" "}
                  <a className="link mono" href={`/admin/orders/${r.order_id}`}>
                    {r.ref}
                  </a>{" "}
                  · {r.name} &lt;{r.email}&gt; · written {formatDateTime(r.submitted_at)}
                </p>
              </div>
              <blockquote style={{ margin: 0, whiteSpace: "pre-wrap" }}>{r.body}</blockquote>
              {r.moderated_at && (
                <p className="muted">
                  {r.status === "rejected" ? `Not published (${REASON[r.reject_reason ?? "unrelated"]})` : "Published"} by {r.moderated_by},{" "}
                  {formatDateTime(r.moderated_at)}
                </p>
              )}
              {r.status !== "withdrawn" && (
                <div className="flex flex-wrap items-end gap-3">
                  {r.status !== "published" && (
                    <form action={reviewAction}>
                      <input type="hidden" name="id" value={r.id} />
                      <input type="hidden" name="op" value="publish" />
                      <input type="hidden" name="back" value={status} />
                      <button className="btn" type="submit">
                        Publish
                      </button>
                    </form>
                  )}
                  {r.status !== "rejected" && (
                    <form action={reviewAction} className="flex flex-wrap items-end gap-3">
                      <input type="hidden" name="id" value={r.id} />
                      <input type="hidden" name="op" value="reject" />
                      <input type="hidden" name="back" value={status} />
                      <div className="field">
                        <label htmlFor={`reason-${r.id}`}>Reason, shown to the buyer</label>
                        <select id={`reason-${r.id}`} name="reason" className="select" defaultValue="" required>
                          <option value="" disabled>
                            Choose a reason
                          </option>
                          {REJECT_REASONS.map((k) => (
                            <option key={k} value={k}>
                              {REASON[k]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <button className="btn btn--secondary" type="submit">
                        {r.status === "published" ? "Take down" : "Don't publish"}
                      </button>
                    </form>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
