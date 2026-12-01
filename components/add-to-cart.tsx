import { getTranslations } from "next-intl/server";
import { Chevron } from "@/components/icons";

/** Add to cart for an orderable unit: a plain form post (works without JavaScript), then the cart. */
export async function AddToCart({ engineId, inCart }: { engineId: string; inCart: boolean }) {
  const t = await getTranslations("cart");
  if (inCart)
    return (
      <a className="btn btn--red btn--block arrow-nudge" href="/cart">
        {t("inCart")}
        <Chevron size={11} />
      </a>
    );
  return (
    <form action="/api/cart" method="post" style={{ display: "grid" }}>
      <input type="hidden" name="action" value="add" />
      <input type="hidden" name="engineId" value={engineId} />
      <button className="btn btn--red btn--block" type="submit">
        {t("add")}
      </button>
    </form>
  );
}
