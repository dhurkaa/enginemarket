import { usePageLocale } from "@/i18n/link";
import { useTranslations } from "next-intl";
import { formatCc, formatEur, formatKm } from "@/lib/format";
import type { EngineSummary } from "@/lib/inventory/summary";

export function CardFacts({ s }: { s: EngineSummary }) {
  const t = useTranslations("catalog");
  const tp = useTranslations("pricing");
  const ts = useTranslations("specs");
  const locale = usePageLocale();
  // [name, value, measured]: figures are set in the data face, words in the text face.
  const facts: [string, string, boolean][] = [];
  if (s.displacementCc != null) facts.push([ts("displacement"), formatCc(s.displacementCc, locale), true]);
  if (s.condition && s.condition !== "unknown") facts.push([ts("condition"), ts(`conditions.${s.condition}`), false]);
  if (s.mileageKm != null) facts.push([ts("mileage"), formatKm(s.mileageKm, locale), true]);
  // With neither a confirmed stock state nor a price there is one thing to say, not two.
  const allOnRequest = s.stock === "on_request" && s.priceEur == null && s.startingFromEur == null;

  return (
    <>
      {facts.length > 0 && (
        <dl className="card__facts">
          {facts.map(([k, v, measured]) => (
            <div key={k}>
              <dt className="label">{k}</dt>
              <dd className={measured ? "data" : undefined}>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="card__foot">
        <span className="status" data-status={s.stock}>
          {allOnRequest ? t("allOnRequest") : t(`stock.${s.stock}`)}
        </span>
        {!allOnRequest &&
          (s.priceEur != null ? (
            <span className="card__price data">{formatEur(s.priceEur, locale)}</span>
          ) : s.startingFromEur != null ? (
            <span className="card__price data card__price--from">
              <span className="card__from">{tp("startingFrom")}</span>
              {formatEur(s.startingFromEur, locale)}
            </span>
          ) : (
            <span className="card__price">{t("priceOnRequest")}</span>
          ))}
      </div>
    </>
  );
}
