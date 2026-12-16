import { linker, pageLocale } from "@/i18n/server";
import { pricingNotes } from "@/lib/pricing-text";
import type { Metadata } from "next";
import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { getPublicEngineById } from "@/lib/inventory/repo";
import { getSettings } from "@/lib/settings";
import { cutoutFor } from "@/lib/cutouts";
import { brandPhoto } from "@/lib/brand-photos";
import { displayCode, enginePath, formatEur, splitFamily } from "@/lib/format";
import { orderableNow, readCartIds } from "@/lib/orders/eligibility";
import { quote } from "@/lib/orders/service";
import { toEur } from "@/lib/orders/pricing";
import { Chevron } from "@/components/icons";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("cart");
  return { title: t("title"), robots: { index: false, follow: false } };
}

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function CartPage({ searchParams }: Props) {
  const locale = await pageLocale();
  const lp = await linker();
  const t = await getTranslations("cart");
  const tk = await getTranslations("kind");
  const sp = await searchParams;
  const error = typeof sp.error === "string" ? sp.error : "";
  const ids = await readCartIds();
  const s = await getSettings();
  const engines = (await Promise.all(ids.map((id) => getPublicEngineById(id)))).filter((e) => e != null);
  const rows = engines.map((e) => ({ e, reason: orderableNow(e, s) }));
  const okIds = rows.filter((r) => !r.reason).map((r) => r.e.id);
  const q = okIds.length ? await quote(okIds, "", "private", "") : null;
  const tc = await getTranslations("common");
  const contact = await getTranslations("contact");
  const notes = await pricingNotes(locale);
  const photo = brandPhoto("block-stacks");

  return (
    <main>
      <div className="wrap commerce">
        <header className="page-head seq">
          <h1 className="display display--md" data-seq style={{ ["--d" as string]: "140ms" }}>
            {t("title")}
          </h1>
        </header>

        {error && (
          <p className="form-status form-status--bad" role="alert" style={{ marginBottom: 20 }}>
            {t(`errors.${["full", "not_available", "no_price", "ordering_off", "no_payment"].includes(error) ? error : "not_available"}`)}
          </p>
        )}

        {rows.length === 0 ? (
          <div className="cart-empty">
            <div>
              <h2 className="h2">{t("empty")}</h2>
              <p className="muted">{t("emptyLine")}</p>
              <div className="btn-row">
                <a className="btn btn--red arrow-nudge" href={lp("/engines")}>
                  {t("browse")}
                  <Chevron size={11} />
                </a>
                <a className="btn btn--outline" href={lp("/sourcing")}>
                  {tc("links.sourcing.cta")}
                </a>
              </div>
            </div>
            <div className="cart-empty__photo">
              <Image src={photo.url} alt={photo.alt} fill sizes="(max-width: 800px) 95vw, 46vw" />
            </div>
          </div>
        ) : (
          <div className="commerce__grid">
            <section aria-labelledby="lines-h">
              <h2 id="lines-h" className="sr-only">
                {t("lines")}
              </h2>
              <ul className="lines">
                {rows.map(({ e, reason }) => {
                  const photo = e.photos[0];
                  const cut = photo ? cutoutFor(photo.url) : null;
                  return (
                    <li key={e.id} className="line" data-unavailable={reason ? "true" : undefined}>
                      <a className="line__media" href={lp(enginePath(e))} tabIndex={-1} aria-hidden="true">
                        {photo && <Image src={cut?.url ?? photo.url} alt="" fill sizes="120px" />}
                      </a>
                      <div className="line__body">
                        <p className="card__maker">{e.manufacturer}</p>
                        <p className="line__code">
                          <a href={lp(enginePath(e))}>{displayCode(e.code)}</a>
                        </p>
                        <p className="muted line__meta">
                          {[splitFamily(e.family).series, e.listingKind.value ? tk(e.listingKind.value) : null, e.sku].filter(Boolean).join(" · ")}
                        </p>
                        {reason && (
                          <p className="line__warn">
                            {t(`reasons.${reason}`)} <a href={lp(`/contact?type=quote&engine=${e.id}`)}>{contact("types.quote")}</a>
                          </p>
                        )}
                      </div>
                      <div className="line__side">
                        {e.price && !reason && <p className="line__price tnum">{formatEur(e.price.amountEur, locale)}</p>}
                        <form action="/api/cart" method="post">
                          <input type="hidden" name="locale" value={locale} />
                          <input type="hidden" name="action" value="remove" />
                          <input type="hidden" name="engineId" value={e.id} />
                          <button className="link-btn" type="submit" aria-label={t("removeLabel", { code: displayCode(e.code) })}>
                            {t("remove")}
                          </button>
                        </form>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <p className="form-note" style={{ marginTop: 16 }}>
                {t("unique")}
              </p>
            </section>

            <aside className="summary" aria-labelledby="sum-h">
              <h2 id="sum-h">{t("summary")}</h2>
              {q && (
                <dl>
                  <div>
                    <dt>{t("items", { count: q.lines.length })}</dt>
                    <dd className="tnum">{formatEur(toEur(q.totals.itemsGross), locale)}</dd>
                  </div>
                  <div className="summary__small">
                    <dt>{t("vatIncluded")}</dt>
                    <dd className="tnum">{formatEur(toEur(q.totals.itemsVat), locale)}</dd>
                  </div>
                  <div>
                    <dt>{t("delivery")}</dt>
                    <dd>{t("deliveryLater")}</dd>
                  </div>
                </dl>
              )}
              {s.ordering.confirmBeforePayment && <p className="form-note">{t("confirmFirst")}</p>}
              <p className="form-note">{notes.deliveryNote}</p>
              {okIds.length > 0 ? (
                <a className="btn btn--red btn--block arrow-nudge" href={lp("/checkout")}>
                  {t("checkout")}
                  <Chevron size={11} />
                </a>
              ) : (
                <p className="form-note">{t("nothingOrderable")}</p>
              )}
              <a className="btn btn--outline btn--block" href={lp("/engines")}>
                {t("continue")}
              </a>
            </aside>
          </div>
        )}
      </div>
    </main>
  );
}
