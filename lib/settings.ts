import "server-only";
import { cached, invalidate } from "@/lib/cache";
import { cache } from "react";
import { z } from "zod";
import { site } from "@/config/site";
import { getDb, type Queryable } from "@/lib/db";
import { log } from "@/lib/log";

const str = (max: number) => z.string().trim().max(max).default("");
const perLocale = (max: number) => z.object({ en: str(max), de: str(max), cs: str(max), sk: str(max) }).default({ en: "", de: "", cs: "", sk: "" });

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
  bank: z.object({ holder: str(200), iban: str(42), bic: str(11), bankName: str(200) }).default({ holder: "", iban: "", bic: "", bankName: "" }),
  ordering: z
    .object({
      enabled: z.boolean().default(false),
      confirmBeforePayment: z.boolean().default(true),
      holdHours: z.number().int().min(1).max(336).default(72),
      shippingVatRate: z.number().min(0).max(0.99).default(0.23),
      rates: z.record(z.string().length(2), z.number().min(0)).default({}),
      // Where the business is registered for VAT. Orders to other countries may need a person to check VAT.
      homeCountry: z.string().length(2).default("SK"),
      // Private buyers abroad: charge the home rate ("origin", fine below the EU distance-selling threshold)
      // or hold the order so the team applies the destination rate ("confirm", needed once registered for OSS).
      foreignConsumerVat: z.enum(["origin", "confirm"]).default("origin"),
    })
    .default({ enabled: false, confirmBeforePayment: true, holdHours: 72, shippingVatRate: 0.23, rates: {}, homeCountry: "SK", foreignConsumerVat: "origin" }),
  // Price and delivery wording the storefront shows beside advertised amounts. Empty fields fall back to
  // the translated defaults in messages/<locale>.json (the "pricing" block). Edited under /admin/settings.
  pricing: z
    .object({
      disclaimer: perLocale(600),
      deliveryNote: perLocale(300),
    })
    .default({ disclaimer: { en: "", de: "", cs: "", sk: "" }, deliveryNote: { en: "", de: "", cs: "", sk: "" } }),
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

/**
 * Reads the settings through a given connection. Code that is inside a transaction must use this (or read
 * the settings before the transaction starts): on the embedded database a second connection would wait for
 * the transaction it is called from.
 */
export async function readSettings(q: Queryable): Promise<Settings> {
  const base = defaults();
  const { rows } = await q.query<{ key: string; value: unknown }>("select key, value from settings");
  const stored = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  const merged: Record<string, unknown> = {};
  for (const k of Object.keys(base) as SettingsSection[]) {
    merged[k] = { ...base[k], ...((stored[k] as object) ?? {}) };
  }
  const parsed = settingsSchema.safeParse(merged);
  return parsed.success ? parsed.data : base;
}

export const getSettings = cache(async (): Promise<Settings> => {
  try {
    return await readSettings(await getDb());
  } catch (err) {
    log.error("settings could not be read; using defaults", err);
    return defaults();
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
  invalidate("settings");
}

/** Settings as anonymous pages read them (lib/cache.ts, tag "settings"). Order pages and every decision read getSettings(). */
export const getPublicSettings = cached("settings.public", ["settings"], async (): Promise<Settings> => {
  try {
    return await readSettings(await getDb());
  } catch (err) {
    log.error("settings could not be read; using defaults", err);
    return defaults();
  }
});
