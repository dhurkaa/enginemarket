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
        {!allOnRequest && (
          <span className={`card__price${s.priceEur != null || s.startingFromEur != null ? " data" : ""}`}>
            {s.priceEur != null ? formatEur(s.priceEur, locale) : s.startingFromEur != null ? tp("from", { price: formatEur(s.startingFromEur, locale) }) : t("priceOnRequest")}
          </span>
        )}
      </div>
    </>
  );
}
