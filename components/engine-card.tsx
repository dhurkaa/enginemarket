import { useLinker, usePageLocale } from "@/i18n/link";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { formatCc, formatEur, formatKm } from "@/lib/format";
import type { EngineSummary } from "@/lib/inventory/summary";
import { ShortlistButtons } from "@/components/shortlist-buttons";

/**
 * One listing, as a card or (inside `.cards--list`) as a row: the same markup, laid out by CSS.
 * Shows only public values. Works in server and client components.
 */
export function EngineCard({ s, eager = false, heading = "h3" }: { s: EngineSummary; eager?: boolean; heading?: "h2" | "h3" }) {
  const locale = usePageLocale();
  const lp = useLinker();
  const t = useTranslations("catalog");
  const tk = useTranslations("kind");
  const ts = useTranslations("specs");
  const H = heading;
  // [name, value, measured]: figures are set in the data face, words in the text face.
  const facts: [string, string, boolean][] = [];
  if (s.displacementCc != null) facts.push([ts("displacement"), formatCc(s.displacementCc, locale), true]);
  if (s.condition && s.condition !== "unknown") facts.push([ts("condition"), ts(`conditions.${s.condition}`), false]);
  if (s.mileageKm != null) facts.push([ts("mileage"), formatKm(s.mileageKm, locale), true]);
  // With neither a confirmed stock state nor a price there is one thing to say, not two.
  const allOnRequest = s.stock === "on_request" && s.priceEur == null;
  return (
    <article className="card" data-stock={s.stock}>
      <div className={`card__media${s.photo && !s.photo.cut ? " card__media--photo" : ""}`}>
        {s.photo ? (
          <Image src={s.photo.src} alt={s.photo.alt} fill loading={eager ? "eager" : "lazy"} sizes="(max-width: 540px) 100vw, (max-width: 1180px) 50vw, 340px" />
        ) : (
          <span className="card__noimg">{t("noPhoto")}</span>
        )}
        {s.kind && <span className="card__kind">{tk(s.kind)}</span>}
      </div>
      <div className="card__body">
        <p className="card__maker">{s.maker}</p>
        <H className="card__code data">
          <a href={lp(s.href)}>{s.code}</a>
        </H>
        {s.series && (
          <p className="card__family">
            {t("family", { family: s.series })}
            {s.detail && <span> · {s.detail}</span>}
          </p>
        )}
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
          {!allOnRequest && <span className={`card__price${s.priceEur != null ? " data" : ""}`}>{s.priceEur != null ? formatEur(s.priceEur, locale) : t("priceOnRequest")}</span>}
        </div>
      </div>
      <ShortlistButtons item={{ id: s.id, label: s.label }} />
    </article>
  );
}
