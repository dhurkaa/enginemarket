import { linker, pageLocale } from "@/i18n/server";
import { getTranslations } from "next-intl/server";
import { Chevron } from "@/components/icons";
import { PendingButton } from "@/components/pending-button";

export async function AddToCart({ engineId, inCart }: { engineId: string; inCart: boolean }) {
  const lp = await linker();
  const t = await getTranslations("cart");
  if (inCart)
    return (
      <a className="btn btn--red btn--block arrow-nudge" href={lp("/cart")}>
        {t("inCart")}
        <Chevron size={11} />
      </a>
    );
  return (
    <form action="/api/cart" method="post" style={{ display: "grid" }}>
      <input type="hidden" name="action" value="add" />
      <input type="hidden" name="locale" value={await pageLocale()} />
      <input type="hidden" name="engineId" value={engineId} />
      <PendingButton className="btn btn--red btn--block" pending={t("adding")}>
        {t("add")}
      </PendingButton>
    </form>
  );
}
