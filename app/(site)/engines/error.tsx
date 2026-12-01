"use client";

import { useTranslations } from "next-intl";

/** The catalogue failed to load (database unreachable): say so plainly and offer a retry and a way out. */
export default function CatalogError({ reset }: { error: Error; reset: () => void }) {
  const t = useTranslations("catalog");
  return (
    <main>
      <div className="wrap" style={{ paddingBlock: "64px 96px" }}>
        <div className="empty" role="alert" data-testid="stock-error">
          <h1 className="h2">{t("errorTitle")}</h1>
          <p className="muted">{t("errorLine")}</p>
          <div className="btn-row">
            <button className="btn btn--red btn--sm" type="button" onClick={() => reset()}>
              {t("retry")}
            </button>
            <a className="btn btn--outline btn--sm" href="/sourcing">
              {t("emptySourcing")}
            </a>
          </div>
        </div>
      </div>
    </main>
  );
}
