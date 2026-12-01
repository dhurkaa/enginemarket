"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";

/** A listing failed to render: say so, offer a retry, and keep the way back to the inventory open. */
export default function EngineError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("pdp");
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main>
      <div className="wrap" style={{ paddingBlock: "64px 96px" }}>
        <div className="empty" role="alert">
          <h1 className="h2">{t("errorTitle")}</h1>
          <p className="muted">{t("errorLine")}</p>
          <div className="btn-row">
            <button className="btn btn--red btn--sm" type="button" onClick={() => reset()}>
              {t("retry")}
            </button>
            <a className="btn btn--outline btn--sm" href="/engines">
              {t("backToInventory")}
            </a>
          </div>
        </div>
      </div>
    </main>
  );
}
