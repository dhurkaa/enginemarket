import { PendingButton } from "@/components/pending-button";
import { documentsFor } from "@/lib/documents/service";
import { linker } from "@/i18n/server";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { getSettings } from "@/lib/settings";
import { formatDateTime, formatIban } from "@/lib/format";
import { formatCents, sumCents } from "@/lib/orders/pricing";
import { bankFor, getOrderForCustomer, type FullOrder, type OrderStatus } from "@/lib/orders/service";
import { orderToken } from "@/lib/orders/access";
import { canReview, reviewForOrder } from "@/lib/reviews/service";
import { shortName } from "@/lib/validation";
import { OrderReview } from "@/components/reviews";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("order"))("eyebrow"), robots: { index: false, follow: false } };
}

type Props = { params: Promise<{ ref: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const STEPS: { status: OrderStatus; at: keyof FullOrder }[] = [
  { status: "pending_confirmation", at: "created_at" },
  { status: "awaiting_payment", at: "confirmed_at" },
  { status: "paid", at: "paid_at" },
  { status: "shipped", at: "shipped_at" },
  { status: "delivered", at: "delivered_at" },
];

export default async function OrderPage({ params, searchParams }: Props) {
  const lp = await linker();
  const { ref } = await params;
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  // The secret arrives in a cookie only this order's pages receive; proxy.ts moved it there from the mailed link.
  const o = await getOrderForCustomer(ref, await orderToken());
  if (!o) notFound();
  const t = await getTranslations("order");
  const s = await getSettings();
  const docs = await documentsFor(o, s);
  // The account given with this order, so a later change of settings can never redirect its payment.
  const bank = (await bankFor(o)) ?? s.bank;
  const locale = await getLocale();
  const review = await reviewForOrder(o.id);
  const country = new Intl.DisplayNames([locale], { type: "region" }).of(o.ship_country) ?? o.ship_country;
  const closed = ["cancelled", "expired", "refunded"].includes(o.status);
  const reached = (k: number) => {
    const st = STEPS[k];
    return Boolean(o[st.at]) || STEPS.findIndex((x) => x.status === o.status) >= k;
  };
  const flash = one("paid")
    ? o.status === "paid"
      ? "paid"
      : "paidPending"
    : one("failed")
      ? "failed"
      : one("cancelled")
        ? "payCancelled"
        : one("done") === "cancelled"
          ? "cancelled"
          : one("error")
            ? "error"
            : "";

  return (
    <main>
      <div className="wrap commerce">
        <header className="page-head seq">
          <p className="eyebrow" data-seq style={{ ["--d" as string]: "80ms" }}>
            {t("eyebrow")}
          </p>
          <h1 className="display display--md" data-seq style={{ ["--d" as string]: "140ms" }}>
            {o.ref}
          </h1>
          <p className="lead" data-seq style={{ ["--d" as string]: "220ms" }}>
            <span className="status-pill" data-status={o.status}>
              {t(`status.${o.status}`)}
            </span>{" "}
            {t("placedOn", { date: formatDateTime(o.created_at, locale) })}
          </p>
        </header>

        {flash && (
          <p className={`notice-line ${["failed", "error", "payCancelled"].includes(flash) ? "notice-line--bad" : ""}`} role="status">
            {t(`flash.${flash}`)}
          </p>
        )}

        <div className="commerce__grid">
          <section className="order-main">
            {!closed && (
              <ol className="order-steps" aria-label={t("progress")}>
                {STEPS.map((st, k) => (
                  <li key={st.status} data-done={reached(k)} aria-current={o.status === st.status ? "step" : undefined}>
                    <span className="order-steps__dot" aria-hidden="true" />
                    <span className="order-steps__label">{t(`steps.${st.status}`)}</span>
                    {o[st.at] && <span className="order-steps__at">{formatDateTime(String(o[st.at]), locale)}</span>}
                  </li>
                ))}
              </ol>
            )}

            <div className="order-next">
              {o.status === "pending_confirmation" && (
                <>
                  <h2 className="h3">{t("next.pending")}</h2>
                  <ul className="order-reasons">
                    {o.confirm_reasons.map((r) => (
                      <li key={r}>{t(`reasons.${r}`)}</li>
                    ))}
                  </ul>
                  {o.expires_at && <p className="muted">{t("heldUntil", { date: formatDateTime(o.expires_at, locale) })}</p>}
                </>
              )}
              {o.status === "awaiting_payment" && o.payment_method === "card" && o.total_gross_cents != null && (
                <>
                  <h2 className="h3">{t("next.payCard")}</h2>
                  <form action={lp(`/orders/${o.ref}/action`)} method="post">
                    <input type="hidden" name="action" value="pay" />
                    <PendingButton className="btn btn--red" pending={t("opening")}>
                      {t("payNow", { amount: formatCents(o.total_gross_cents, locale) })}
                    </PendingButton>
                  </form>
                  <p className="form-note">{t("cardNote")}</p>
                  {o.expires_at && <p className="muted">{t("heldUntil", { date: formatDateTime(o.expires_at, locale) })}</p>}
                </>
              )}
              {o.status === "awaiting_payment" && o.payment_method === "bank_transfer" && o.total_gross_cents != null && (
                <>
                  <h2 className="h3">{t("next.payTransfer")}</h2>
                  <dl className="bank">
                    {[
                      [t("bank.holder"), bank.holder],
                      [t("bank.iban"), formatIban(bank.iban)],
                      [t("bank.bic"), bank.bic],
                      [t("bank.name"), bank.bankName],
                      [t("bank.amount"), formatCents(o.total_gross_cents, locale)],
                      [t("bank.reference"), o.ref],
                    ]
                      .filter(([, v]) => v)
                      .map(([k, v]) => (
                        <div key={k}>
                          <dt>{k}</dt>
                          <dd className="tnum">{v}</dd>
                        </div>
                      ))}
                  </dl>
                  {o.expires_at && <p className="muted">{t("heldUntil", { date: formatDateTime(o.expires_at, locale) })}</p>}
                </>
              )}
              {o.status === "paid" && <h2 className="h3">{t("next.paid")}</h2>}
              {(o.status === "shipped" || o.status === "delivered") && (
                <>
                  <h2 className="h3">{o.status === "shipped" ? t("next.shipped") : t("next.delivered")}</h2>
                  <dl className="bank">
                    {o.carrier && (
                      <div>
                        <dt>{t("carrier")}</dt>
                        <dd>{o.carrier}</dd>
                      </div>
                    )}
                    {o.tracking_number && (
                      <div>
                        <dt>{t("tracking")}</dt>
                        <dd className="tnum">
                          {o.tracking_url ? (
                            <a href={o.tracking_url} rel="noopener noreferrer" target="_blank">
                              {o.tracking_number}
                            </a>
                          ) : (
                            o.tracking_number
                          )}
                        </dd>
                      </div>
                    )}
                  </dl>
                </>
              )}
              {closed && (
                <>
                  <h2 className="h3">{t(`closed.${o.status}`)}</h2>
                  {o.cancel_reason && <p className="muted">{o.cancel_reason}</p>}
                </>
              )}
            </div>

            <div className="order-blocks">
              <div>
                <h2 className="label-h">{t("deliverTo")}</h2>
                <p>
                  {o.ship_name}
                  <br />
                  {o.ship_street}
                  <br />
                  {o.ship_postcode} {o.ship_town}
                  <br />
                  {country}
                </p>
              </div>
              <div>
                <h2 className="label-h">{t("contact")}</h2>
                <p>
                  {o.name}
                  {o.company ? `, ${o.company}` : ""}
                  <br />
                  {o.email}
                  <br />
                  {o.phone}
                </p>
              </div>
            </div>

            {(docs.confirmation || docs.invoice) && (
              <div className="order-docs" data-testid="order-documents">
                <h2 className="label-h">{t("documents.title")}</h2>
                <ul>
                  {docs.confirmation && (
                    <li>
                      <a href={lp(`/orders/${o.ref}/confirmation`)} target="_blank" rel="noopener">
                        <span className="order-docs__name">{t("documents.confirmation")}</span>
                        <span className="order-docs__type">{t("documents.pdf")}</span>
                        <span className="sr-only">, {t("documents.newTab")}</span>
                      </a>
                    </li>
                  )}
                  {docs.invoice && (
                    <li>
                      <a href={lp(`/orders/${o.ref}/invoice`)} target="_blank" rel="noopener">
                        <span className="order-docs__name">{t("documents.invoice", { number: docs.invoice.number })}</span>
                        <span className="order-docs__type">{t("documents.pdf")}</span>
                        <span className="sr-only">, {t("documents.newTab")}</span>
                      </a>
                    </li>
                  )}
                </ul>
              </div>
            )}

            {(review || canReview(o)) && <OrderReview orderRef={o.ref} review={review} suggestedName={shortName(o.name)} flash={one("review")} />}

            {(o.status === "pending_confirmation" || o.status === "awaiting_payment") && (
              <details className="order-cancel">
                <summary>{t("cancel.open")}</summary>
                <form action={lp(`/orders/${o.ref}/action`)} method="post">
                  <input type="hidden" name="action" value="cancel" />
                  <p className="muted">{t("cancel.line")}</p>
                  <PendingButton className="btn btn--outline btn--sm" pending={t("cancel.cancelling")}>
                    {t("cancel.confirm")}
                  </PendingButton>
                </form>
              </details>
            )}
          </section>

          <aside className="summary" aria-labelledby="o-sum">
            <h2 id="o-sum">{t("summary")}</h2>
            <ul className="summary__lines">
              {o.items.map((i) => (
                <li key={i.engine_id}>
                  <span>
                    {i.title}
                    <small className="muted"> · {i.sku}</small>
                  </span>
                  <span className="tnum">{formatCents(i.unit_gross_cents, locale)}</span>
                </li>
              ))}
            </ul>
            <dl>
              <div className="summary__small">
                <dt>{t("vatIncl")}</dt>
                <dd className="tnum">{formatCents(sumCents([o.items_vat_cents, o.shipping_vat_cents ?? 0]), locale)}</dd>
              </div>
              <div>
                <dt>{t("delivery")}</dt>
                <dd className="tnum">{o.shipping_gross_cents != null ? formatCents(o.shipping_gross_cents, locale) : t("toConfirm")}</dd>
              </div>
              <div className="summary__total">
                <dt>{t("total")}</dt>
                <dd className="tnum">{o.total_gross_cents != null ? formatCents(o.total_gross_cents, locale) : t("toConfirm")}</dd>
              </div>
            </dl>
            <p className="form-note">{t("keepLink")}</p>
          </aside>
        </div>
      </div>
    </main>
  );
}
