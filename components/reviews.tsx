import { getLocale, getTranslations } from "next-intl/server";
import { site } from "@/config/site";
import type { PublicReview, Review } from "@/lib/reviews/service";

const STAR = "M10 1.8l2.45 5.17 5.66.7-4.16 3.9 1.06 5.6L10 14.43l-5.01 2.74 1.06-5.6-4.16-3.9 5.66-.7z";

function Row({ size }: { size: number }) {
  return (
    <>
      {[0, 1, 2, 3, 4].map((i) => (
        <svg key={i} width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
          <path d={STAR} />
        </svg>
      ))}
    </>
  );
}

export async function Stars({ value, size = 16 }: { value: number; size?: number }) {
  const t = await getTranslations("reviews");
  const pct = Math.max(0, Math.min(100, (value / 5) * 100));
  return (
    <span className="stars" role="img" aria-label={t("stars", { rating: formatRating(value) })}>
      <span className="stars__off">
        <Row size={size} />
      </span>
      <span className="stars__on" style={{ width: `${pct}%` }}>
        <Row size={size} />
      </span>
    </span>
  );
}

export const formatRating = (v: number) => (Math.round(v * 10) / 10).toLocaleString("en", { minimumFractionDigits: v % 1 ? 1 : 0, maximumFractionDigits: 1 });

export async function monthYear(iso: string) {
  const locale = await getLocale();
  return new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: site.contact.timeZone }).format(new Date(iso));
}
async function countryName(code: string) {
  const locale = await getLocale();
  return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
}

export async function ReviewCard({ r, headingLevel = 3 }: { r: PublicReview; headingLevel?: 2 | 3 }) {
  const t = await getTranslations("reviews");
  const H = `h${headingLevel}` as "h2" | "h3";
  return (
    <article className="review-card">
      <Stars value={r.rating} />
      <blockquote className="review-card__body">
        <p>{r.body}</p>
      </blockquote>
      <footer className="review-card__by">
        <H className="review-card__name">
          {r.displayName}
          <span className="muted">, {await countryName(r.country)}</span>
        </H>
        <p className="review-card__meta">
          <span className="review-card__verified">{t("verified")}</span>
          <span>
            {r.engines} · {t("deliveredOn", { date: await monthYear(r.deliveredAt) })}
          </span>
        </p>
      </footer>
    </article>
  );
}

export async function ReviewSummary({ count, average, link }: { count: number; average: number; link?: boolean }) {
  const t = await getTranslations("reviews");
  const inner = (
    <>
      <Stars value={average} />
      <strong className="tnum">{t("average", { average: formatRating(average) })}</strong>
      <span className="muted">{t("basedOn", { count })}</span>
    </>
  );
  return link ? (
    <a className="review-summary" href="/reviews">
      {inner}
    </a>
  ) : (
    <p className="review-summary">{inner}</p>
  );
}

export async function ReviewPolicy({ id = "review-policy" }: { id?: string }) {
  const t = await getTranslations("reviews.policy");
  const items = t.raw("items") as string[];
  return (
    <section className="review-policy" aria-labelledby={id}>
      <h2 id={id} className="h3">
        {t("h")}
      </h2>
      <ul>
        {items.map((i) => (
          <li key={i.slice(0, 24)}>{i}</li>
        ))}
      </ul>
    </section>
  );
}

export async function OrderReview({
  orderRef,
  token,
  review,
  suggestedName,
  flash,
}: {
  orderRef: string;
  token: string;
  review: Review | null;
  suggestedName: string;
  flash: string;
}) {
  const t = await getTranslations("order.review");
  const bad = ["invalid", "exists", "not_delivered", "not_found", "state"].includes(flash);
  return (
    <section className="order-review" id="review" aria-labelledby="review-h">
      <h2 id="review-h" className="h3">
        {review ? t("yours") : t("h")}
      </h2>
      {flash && (
        <p className={`notice-line ${bad ? "notice-line--bad" : ""}`} role={bad ? "alert" : "status"}>
          {t(`flash.${flash}`)}
        </p>
      )}

      {review ? (
        <>
          <div className="order-review__mine">
            <Stars value={review.rating} />
            <p>{review.body}</p>
            <p className="muted">— {review.display_name}</p>
          </div>
          <p className="order-review__status" data-status={review.status}>
            {review.status === "rejected" ? t("status.rejected", { reason: t(`reasons.${review.reject_reason ?? "unrelated"}`) }) : t(`status.${review.status}`)}
            {review.status === "published" && (
              <>
                {" "}
                <a className="link" href="/reviews">
                  {t("seeAll")}
                </a>
              </>
            )}
          </p>
          {review.status !== "withdrawn" && (
            <details className="order-cancel">
              <summary>{t("withdraw")}</summary>
              <form action={`/api/orders/${orderRef}`} method="post">
                <input type="hidden" name="t" value={token} />
                <input type="hidden" name="action" value="withdraw-review" />
                <p className="muted">{t("withdrawLine")}</p>
                <button className="btn btn--outline btn--sm" type="submit">
                  {t("withdrawConfirm")}
                </button>
              </form>
            </details>
          )}
        </>
      ) : (
        <form className="order-review__form" action={`/api/orders/${orderRef}`} method="post">
          <input type="hidden" name="t" value={token} />
          <input type="hidden" name="action" value="review" />
          <p className="muted">{t("lead")}</p>

          <fieldset className="rate">
            <legend className="field__label">{t("rating")}</legend>
            <div className="rate__stars">
              {[1, 2, 3, 4, 5].map((n) => (
                <label key={n} className="rate__star">
                  <input type="radio" name="rating" value={n} required />
                  <svg width="30" height="30" viewBox="0 0 20 20" aria-hidden="true">
                    <path d={STAR} />
                  </svg>
                  <span className="sr-only">{t("ratingN", { n })}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="field">
            <label htmlFor="review-body">{t("body")}</label>
            <textarea id="review-body" name="body" className="textarea" rows={5} minLength={10} maxLength={2000} required aria-describedby="review-body-hint" />
            <p className="field__hint" id="review-body-hint">
              {t("bodyHint")}
            </p>
          </div>

          <div className="field">
            <label htmlFor="review-name">{t("name")}</label>
            <input
              id="review-name"
              name="displayName"
              className="input"
              defaultValue={suggestedName}
              maxLength={40}
              required
              aria-describedby="review-name-hint"
              autoComplete="off"
            />
            <p className="field__hint" id="review-name-hint">
              {t("nameHint")}
            </p>
          </div>

          <div className="field">
            <label className="check" htmlFor="review-consent">
              <input id="review-consent" name="consent" type="checkbox" required />
              <span>{t("consent")}</span>
            </label>
          </div>

          <div>
            <button className="btn btn--red" type="submit">
              {t("submit")}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
