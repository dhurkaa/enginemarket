import { linker } from "@/i18n/server";
import { getTranslations } from "next-intl/server";

/** Shown when the browser holds no valid cookie for this order: say how to get in, reveal nothing else. */
export default async function OrderLocked() {
  const lp = await linker();
  const t = await getTranslations("order.locked");
  return (
    <main>
      <section className="wrap page-head" style={{ paddingBlock: "88px 120px", gap: 24 }} aria-labelledby="ol-h">
        <p className="eyebrow">{t("eyebrow")}</p>
        <h1 id="ol-h" className="display display--md" style={{ maxWidth: "16em" }}>
          {t("h1")}
        </h1>
        <p className="lead">{t("line")}</p>
        <p>
          <a className="btn btn--outline btn--sm" href={lp("/contact")}>
            {t("contact")}
          </a>
        </p>
      </section>
    </main>
  );
}
