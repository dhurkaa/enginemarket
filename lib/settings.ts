/**
 * Business settings the team edits in /admin/settings: contact details, company identity, bank details,
 * delivery prices and the ordering switches. Stored in the `settings` table; anything never set falls back
 * to config/site.ts and the environment. Empty means "not confirmed": the site leaves it out rather than
 * inventing a value.
 */
import "server-only";
import { cache } from "react";
import { z } from "zod";
import { site } from "@/config/site";
import { getDb } from "@/lib/db";

const str = (max: number) => z.string().trim().max(max).default("");

export const settingsSchema = z.object({
  contact: z
    .object({
      email: str(200),
      phone: str(40),
      whatsapp: str(40),
      hours: str(200),
      address: str(300),
    })
    .default({ email: "", phone: "", whatsapp: "", hours: "", address: "" }),
  company: z
    .object({
      legalName: str(200),
      street: str(200),
      postcode: str(20),
      town: str(100),
      country: str(100),
      registerNumber: str(100),
      vatId: str(40),
      managingDirector: str(200),
    })
    .default({ legalName: "", street: "", postcode: "", town: "", country: "", registerNumber: "", vatId: "", managingDirector: "" }),
  bank: z
    .object({ holder: str(200), iban: str(42), bic: str(11), bankName: str(200) })
    .default({ holder: "", iban: "", bic: "", bankName: "" }),
  ordering: z
    .object({
      /** Direct ordering is off until the business has confirmed prices, VAT handling, terms and delivery. */
      enabled: z.boolean().default(false),
      /** Every order waits for the team to confirm fitment and delivery before the customer is charged. */
      confirmBeforePayment: z.boolean().default(true),
      /** How long units stay held while an order waits for confirmation or payment. */
      holdHours: z.number().int().min(1).max(336).default(72),
      /** VAT rate used for the VAT contained in a delivery price (Slovak standard rate unless changed). */
      shippingVatRate: z.number().min(0).max(0.99).default(0.23),
      /** Confirmed delivery prices per country, gross EUR. A country without a price is confirmed by hand. */
      rates: z.record(z.string().length(2), z.number().min(0)).default({}),
    })
    .default({ enabled: false, confirmBeforePayment: true, holdHours: 72, shippingVatRate: 0.23, rates: {} }),
});
export type Settings = z.output<typeof settingsSchema>;
export type SettingsSection = keyof Settings;

const defaults = (): Settings =>
  settingsSchema.parse({
    contact: {
      email: site.contact.email.published ? site.contact.email.value : "",
      phone: site.contact.phone.published ? site.contact.phone.value : "",
      whatsapp: site.contact.whatsapp.published ? site.contact.whatsapp.value : "",
    },
    company: {
      legalName: site.legalName.published ? site.legalName.value : "",
      street: site.company.street,
      postcode: site.company.postcode,
      town: site.company.town,
      country: site.company.country,
      registerNumber: site.company.registerNumber,
      vatId: site.company.vatId,
      managingDirector: site.company.managingDirector,
    },
  });

/** All settings, defaults filled in. Cached for the duration of one request. */
export const getSettings = cache(async (): Promise<Settings> => {
  const base = defaults();
  try {
    const db = await getDb();
    const { rows } = await db.query<{ key: string; value: unknown }>("select key, value from settings");
    const stored = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    const merged: Record<string, unknown> = {};
    for (const k of Object.keys(base) as SettingsSection[]) {
      merged[k] = { ...base[k], ...((stored[k] as object) ?? {}) };
    }
    const parsed = settingsSchema.safeParse(merged);
    return parsed.success ? parsed.data : base;
  } catch (err) {
    console.error("[settings]", err);
    return base;
  }
});

export async function saveSettings<K extends SettingsSection>(key: K, value: Settings[K], actor: string) {
  const db = await getDb();
  const checked = settingsSchema.shape[key].parse(value);
  await db.query(
    `insert into settings (key, value, updated_by) values ($1, $2, $3)
     on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by`,
    [key, JSON.stringify(checked), actor],
  );
}
