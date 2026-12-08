"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { site } from "@/config/site";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("error");
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main>
      <div className="wrap" style={{ paddingBlock: "72px 104px" }}>
        <div className="empty" role="alert">
          <p className="eyebrow">{t("label")}</p>
          <h1 className="h2">{t("h1")}</h1>
          <p className="muted">{t("line", { email: site.contact.email.value })}</p>
          <div className="btn-row">
            <button className="btn btn--red btn--sm" type="button" onClick={() => reset()}>
              {t("button")}
            </button>
            <a className="btn btn--outline btn--sm" href={`mailto:${site.contact.email.value}`}>
              {site.contact.email.value}
            </a>
          </div>
        </div>
      </div>
    </main>
  );
}
