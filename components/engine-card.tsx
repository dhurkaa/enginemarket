import { useLinker } from "@/i18n/link";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { CardFacts } from "@/components/card-facts";
import { QuickViewButton, type QuickListing } from "@/components/quick-view";
import type { EngineSummary } from "@/lib/inventory/summary";
import { ShortlistButtons } from "@/components/shortlist-buttons";

/**
 * One listing, as a card or (inside `.cards--list`) as a row: the same markup, laid out by CSS.
 * Shows only public values. Works in server and client components.
 */
export function EngineCard({ s, eager = false, heading = "h3", views }: { s: EngineSummary; eager?: boolean; heading?: "h2" | "h3"; views?: QuickListing["views"] }) {
  const lp = useLinker();
  const t = useTranslations("catalog");
  const tk = useTranslations("kind");
  const H = heading;
  return (
    <article className="card" data-stock={s.stock}>
      <div data-engine-photo className={`card__media${s.photo && !s.photo.cut ? " card__media--photo" : ""}`}>
        {s.photo ? (
          <Image src={s.photo.src} alt={s.photo.alt} fill loading={eager ? "eager" : "lazy"} sizes="(max-width: 540px) 100vw, (max-width: 1180px) 50vw, 340px" />
        ) : (
          <span className="card__noimg">{t("noPhoto")}</span>
        )}
      </div>
      <div className="card__body">
        <div className="card__type">
          <p className="card__maker">{s.maker}</p>
          {s.kind && <span className="card__kind">{tk(s.kind)}</span>}
        </div>
        <H className="card__code data">
          <a data-engine-link href={lp(s.href)}>
            {s.code}
          </a>
        </H>
        {s.series && (
          <p className="card__family">
            {t("family", { family: s.series })}
            {s.detail && <span> · {s.detail}</span>}
          </p>
        )}
        <CardFacts s={s} />
      </div>
      <ShortlistButtons item={{ id: s.id, label: s.label }}>
        <QuickViewButton item={s} views={views} />
      </ShortlistButtons>
    </article>
  );
}
