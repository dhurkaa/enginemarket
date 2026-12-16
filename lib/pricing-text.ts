import "server-only";
import { getTranslations } from "next-intl/server";
import { toLocale } from "@/i18n/config";
import { getPublicSettings } from "@/lib/settings";

/**
 * The sentences the storefront shows beside advertised amounts: the pricing disclaimer and the delivery
 * note. Both have translated defaults (messages/<locale>.json, "pricing") and can be reworded per language
 * under /admin/settings without a deployment; an empty setting means the default.
 */
export async function pricingNotes(locale: string): Promise<{ deliveryNote: string; disclaimer: string }> {
  const l = toLocale(locale);
  const t = await getTranslations("pricing");
  const s = await getPublicSettings();
  return {
    deliveryNote: s.pricing.deliveryNote[l]?.trim() || t("deliveryNote"),
    disclaimer: s.pricing.disclaimer[l]?.trim() || t("disclaimer"),
  };
}
