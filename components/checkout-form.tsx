"use client";

import { useLinker } from "@/i18n/link";
import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { site } from "@/config/site";
import { checkoutSchema } from "@/lib/validation";
import { Checkbox, Field, Segmented, SubmitButton, Trap, useApiForm } from "@/components/form-kit";

type Line = { id: string; title: string; gross: number; vat: number };

const eur = (cents: number, locale: string) => new Intl.NumberFormat(locale === "en" ? "en-IE" : locale, { style: "currency", currency: "EUR" }).format(cents / 100);

export function CheckoutForm({
  lines,
  rates,
  shippingVatRate,
  confirmFirst,
  methods,
  holdHours,
  unavailable,
  homeCountry,
  foreignConsumersConfirmed,
  deliveryNote,
  disclaimer,
}: {
  lines: Line[];
  rates: Record<string, number>;
  shippingVatRate: number;
  confirmFirst: boolean;
  methods: ("card" | "bank_transfer")[];
  holdHours: number;
  unavailable: number;
  homeCountry: string;
  foreignConsumersConfirmed: boolean;
  deliveryNote: string;
  disclaimer: string;
}) {
  const lp = useLinker();
  const t = useTranslations("checkout");
  const tf = useTranslations("form");
  const locale = useLocale();
  const [gone, setGone] = useState<string[]>([]);
  const [changed, setChanged] = useState(false);
  const form = useApiForm<typeof checkoutSchema, { ref: string; next: string }>({
    schema: checkoutSchema,
    endpoint: "/api/orders",
    initial: {
      customerType: "private",
      name: "",
      email: "",
      phone: "",
      company: "",
      vatId: "",
      shipName: "",
      street: "",
      postcode: "",
      town: "",
      country: "",
      vin: "",
      vehicle: "",
      notes: "",
      paymentMethod: methods[0] ?? "",
      terms: "",
      website: "",
      // The total shown on this page: if a price changes before the order is placed, it is refused instead
      // of charging an amount the buyer never saw.
      expectedItemsCents: String(lines.reduce((s, l) => s + l.gross, 0)),
    },
    onSent: (r) => window.location.assign(lp(r.next)),
    handle: (status, body) => {
      if (status === 409 && Array.isArray(body.unavailable)) {
        setGone(body.unavailable as string[]);
        return true;
      }
      if (status === 409 && body.error === "changed") {
        setChanged(true);
        return true;
      }
      return false;
    },
  });

  const countries = useMemo(() => {
    const names = new Intl.DisplayNames([locale], { type: "region" });
    return site.countries.map((c) => ({ c, n: names.of(c) ?? c })).sort((a, b) => a.n.localeCompare(b.n, locale));
  }, [locale]);

  const country = form.values.country;
  const rate = country ? rates[country] : undefined;
  const itemsGross = lines.reduce((s, l) => s + l.gross, 0);
  const itemsVat = lines.reduce((s, l) => s + l.vat, 0);
  const shipGross = rate != null ? Math.round(rate * 100) : null;
  const shipVat = shipGross != null ? shipGross - Math.round(shipGross / (1 + shippingVatRate)) : null;
  const abroad = Boolean(country) && country !== homeCountry;
  const crossBorderVat = abroad && (form.values.customerType === "business" ? Boolean(form.values.vatId) : foreignConsumersConfirmed);
  const waits = confirmFirst || rate == null || crossBorderVat;
  const sending = form.state === "sending" || form.state === "sent";

  return (
    <form className="commerce__grid checkout-flow" onSubmit={form.submit} noValidate data-testid="checkout-form" aria-describedby="co-status">
      <div className="form-grid lead-form checkout">
        <fieldset className="field co-section">
          <legend className="co-section__h">{t("buyer")}</legend>
          <Segmented
            form={form}
            idPrefix="co"
            name="customerType"
            legend={tf("customerType")}
            options={[
              { value: "private", label: tf("private") },
              { value: "business", label: tf("business") },
            ]}
          />
          <div className="field-row">
            <Field form={form} idPrefix="co" name="name" label={tf("name")} autoComplete="name" required half />
            <Field form={form} idPrefix="co" name="email" label={tf("email")} type="email" autoComplete="email" inputMode="email" required half />
          </div>
          <div className="field-row">
            <Field form={form} idPrefix="co" name="phone" label={tf("phone")} type="tel" autoComplete="tel" inputMode="tel" required half hint={t("phoneHint")} />
            {form.values.customerType === "business" ? (
              <Field form={form} idPrefix="co" name="company" label={tf("company")} autoComplete="organization" required half />
            ) : (
              <span />
            )}
          </div>
          {form.values.customerType === "business" && (
            <Field form={form} idPrefix="co" name="vatId" label={tf("vatId")} hint={tf("vatIdHint")} optional={tf("optional")} autoCapitalize="characters" mono />
          )}
        </fieldset>

        <fieldset className="field co-section">
          <legend className="co-section__h">{t("address")}</legend>
          <Field form={form} idPrefix="co" name="shipName" label={t("shipName")} hint={t("shipNameHint")} optional={tf("optional")} autoComplete="shipping name" />
          <Field form={form} idPrefix="co" name="street" label={t("street")} autoComplete="shipping street-address" required />
          <div className="field-row">
            <Field form={form} idPrefix="co" name="postcode" label={t("postcode")} autoComplete="shipping postal-code" required half />
            <Field form={form} idPrefix="co" name="town" label={t("town")} autoComplete="shipping address-level2" required half />
          </div>
          <Field form={form} idPrefix="co" as="select" name="country" label={tf("country")} autoComplete="shipping country" required>
            <option value="">{tf("choose")}</option>
            {countries.map(({ c, n }) => (
              <option key={c} value={c}>
                {n}
              </option>
            ))}
          </Field>
        </fieldset>

        <fieldset className="field co-section">
          <legend className="co-section__h">{t("vehicleH")}</legend>
          <p className="form-note">{t("vehicleLine")}</p>
          <div className="field-row">
            <Field form={form} idPrefix="co" name="vin" label={tf("vin")} optional={tf("optional")} autoCapitalize="characters" spellCheck={false} maxLength={17} mono half />
            <Field form={form} idPrefix="co" name="vehicle" label={tf("vehicle")} hint={tf("vehicleHint")} optional={tf("optional")} half />
          </div>
          <Field form={form} idPrefix="co" as="textarea" name="notes" label={t("notes")} optional={tf("optional")} />
        </fieldset>

        <fieldset className="field co-section">
          <legend className="co-section__h">{t("payment")}</legend>
          <Segmented form={form} idPrefix="co" name="paymentMethod" legend={t("payWith")} options={methods.map((m) => ({ value: m, label: t(`methods.${m}`) }))} />
          <p className="form-note">{t(`methodNote.${form.values.paymentMethod === "bank_transfer" ? "bank_transfer" : "card"}`)}</p>
        </fieldset>
      </div>

      <aside className="summary" aria-labelledby="co-sum">
        <h2 id="co-sum">{t("summary")}</h2>
        <ul className="summary__lines">
          {lines.map((l) => (
            <li key={l.id} data-gone={gone.includes(l.id) || undefined}>
              <span>{l.title}</span>
              <span className="tnum">{eur(l.gross, locale)}</span>
            </li>
          ))}
        </ul>
        <dl aria-live="polite" aria-atomic="true">
          <div className="summary__small">
            <dt>{t("vatIncl")}</dt>
            <dd className="tnum">{eur(itemsVat + (shipVat ?? 0), locale)}</dd>
          </div>
          <div>
            <dt>{t("delivery")}</dt>
            <dd className="tnum" key={country}>
              {shipGross != null ? eur(shipGross, locale) : country ? t("deliveryConfirm") : t("deliveryChoose")}
            </dd>
          </div>
          <div className="summary__total">
            <dt>{t("total")}</dt>
            <dd className="tnum" key={shipGross}>
              {shipGross != null ? eur(itemsGross + shipGross, locale) : `${eur(itemsGross, locale)} + ${t("deliveryShort")}`}
            </dd>
          </div>
        </dl>
        {waits && <p className="form-note">{crossBorderVat ? t("waitVat") : rate == null && country ? t("waitDelivery") : confirmFirst ? t("waitFit") : null}</p>}
        {shipGross == null && <p className="form-note">{deliveryNote}</p>}
        <p className="form-note">{disclaimer}</p>
        {unavailable > 0 && <p className="line__warn">{t("someGone", { count: unavailable })}</p>}
        {!gone.length && (
          <a className="summary__back" href={lp("/cart")}>
            {t("backToCart")}
          </a>
        )}
      </aside>
      <div className="form-grid">
        <Checkbox form={form} name="terms" idPrefix="co">
          {t.rich("terms", { terms: (c) => <a href={lp("/legal/terms")}>{c}</a>, privacy: (c) => <a href={lp("/legal/privacy")}>{c}</a> })}
        </Checkbox>
        <Trap form={form} idPrefix="co" />

        <p id="co-status" className="form-count" role="status" aria-live="polite">
          {form.status}
        </p>
        {gone.length > 0 && (
          <p className="form-status form-status--bad" role="alert">
            {t("gone")} <a href={lp("/cart")}>{t("backToCart")}</a>
          </p>
        )}
        {changed && (
          <p className="form-status form-status--bad" role="alert">
            {t("changed")}{" "}
            <a className="link" href={lp("/checkout")}>
              {t("changedReload")}
            </a>
          </p>
        )}
        {(form.state === "failed" || form.state === "limited" || form.state === "refused") && (
          <p className="form-status form-status--bad" role="alert">
            {form.state === "failed" ? t("failed") : tf(form.state)}
          </p>
        )}
        <div className="field">
          <SubmitButton state={sending ? "sending" : form.state} label={waits ? t("placeWait") : t("placePay")} sending={t("placing")} block />
          <p className="form-note" style={{ marginTop: 10 }}>
            {waits ? t("afterWait", { hours: holdHours }) : t("afterPay")}
          </p>
        </div>
      </div>
    </form>
  );
}
