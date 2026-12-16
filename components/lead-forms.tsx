"use client";

import { useLinker } from "@/i18n/link";
import { useImperativeHandle, useMemo, type ReactNode, type Ref } from "react";
import { useLocale, useTranslations } from "next-intl";
import { site, type CountryCode } from "@/config/site";
import { leadSchemas } from "@/lib/validation";
import { Checkbox, Field, Segmented, SubmitButton, Trap, useApiForm } from "@/components/form-kit";

type Kind = "quote" | "question" | "compatibility" | "sourcing" | "trade" | "delivery";
type Result = { ref: string; duplicate?: boolean };
export type FormEngine = { id: string; label: string };

const INITIAL: Record<Kind, Record<string, string>> = {
  quote: { customerType: "private", name: "", email: "", phone: "", country: "", company: "", vin: "", vehicle: "", message: "" },
  question: { name: "", email: "", phone: "", message: "" },
  compatibility: { vin: "", make: "", model: "", year: "", engineCode: "", name: "", email: "", phone: "", country: "", message: "" },
  sourcing: { customerType: "private", engineCode: "", vin: "", vehicle: "", partType: "unsure", name: "", email: "", phone: "", country: "", message: "" },
  trade: { company: "", vatId: "", businessType: "workshop", volume: "1-5", name: "", email: "", phone: "", country: "", message: "" },
  delivery: { country: "", destination: "", tailLift: "unsure", name: "", email: "", phone: "", message: "" },
};

function useCountryOptions(choose: string): ReactNode {
  const locale = useLocale();
  return useMemo(() => {
    const names = new Intl.DisplayNames([locale], { type: "region" });
    const list = site.countries.map((c) => ({ c, n: names.of(c) ?? c })).sort((a, b) => a.n.localeCompare(b.n, locale));
    return (
      <>
        <option value="">{choose}</option>
        {list.map(({ c, n }) => (
          <option key={c} value={c}>
            {n}
          </option>
        ))}
      </>
    );
  }, [locale, choose]);
}

export function LeadForm({
  kind,
  idPrefix,
  engine,
  defaults = {},
  onDone,
  chooseCountry,
}: {
  kind: Kind;
  idPrefix: string;
  engine?: FormEngine | null;
  defaults?: Record<string, string>;
  onDone?: (ref: string) => void;
  chooseCountry?: Ref<(country: CountryCode) => void>;
}) {
  const lp = useLinker();
  const t = useTranslations("form");
  const schema = leadSchemas[kind];
  const form = useApiForm<typeof schema, Result>({
    schema,
    endpoint: "/api/leads",
    initial: { kind, website: "", consent: "", ...INITIAL[kind], ...(engine ? { engineId: engine.id } : {}), ...defaults },
    onSent: (r) => onDone?.(r.ref),
  });
  const countries = useCountryOptions(t("choose"));
  // The delivery country directory fills this one field without discarding the rest of the enquiry.
  const set = form.set;
  useImperativeHandle(chooseCountry, () => (country: CountryCode) => set("country", country), [set]);

  if (form.state === "sent" && form.result) {
    return (
      <div className="form-done" role="status" aria-live="polite" data-testid={`lead-sent-${kind}`} tabIndex={-1} ref={(el) => el?.focus()}>
        <p className="eyebrow">{t("sentLabel")}</p>
        <p className="h2">{t(`sentTitle.${kind}`)}</p>
        <p>
          {t("refLine")} <span className="ref">{form.result.ref}</span>
        </p>
        <p className="muted">{t("sentLine")}</p>
        <div className="btn-row form-done__next">
          {/* Inside a dialog the way on is to close it; on a page, back to the list. */}
          <button
            type="button"
            className="btn btn--outline btn--sm form-done__close"
            onClick={(e) => e.currentTarget.closest("dialog")?.dispatchEvent(new Event("cancel", { cancelable: true }))}
          >
            {t("sentClose")}
          </button>
          <a className="btn btn--outline btn--sm form-done__browse" href={lp("/engines")}>
            {t("sentBrowse")}
          </a>
        </div>
      </div>
    );
  }

  const contact = (phone: "required" | "optional", country: "required" | "optional" | "none") => (
    <>
      <div className="field-row">
        <Field form={form} idPrefix={idPrefix} name="name" label={t("name")} autoComplete="name" required half />
        <Field form={form} idPrefix={idPrefix} name="email" label={t("email")} type="email" autoComplete="email" inputMode="email" required half />
      </div>
      <div className="field-row">
        <Field
          form={form}
          idPrefix={idPrefix}
          name="phone"
          label={t("phone")}
          type="tel"
          autoComplete="tel"
          inputMode="tel"
          required={phone === "required"}
          optional={phone === "optional" ? t("optional") : undefined}
          half
        />
        {country !== "none" && (
          <Field
            form={form}
            idPrefix={idPrefix}
            as="select"
            name="country"
            label={t("country")}
            required={country === "required"}
            optional={country === "optional" ? t("optional") : undefined}
            half
          >
            {countries}
          </Field>
        )}
      </div>
    </>
  );

  return (
    <form className="form-grid lead-form" onSubmit={form.submit} noValidate data-testid={`lead-form-${kind}`} aria-describedby={`${idPrefix}-status`}>
      {engine && form.values.engineId && (
        <p className="about-listing">
          <span>
            {t("about")} <strong>{engine.label}</strong>
          </span>
        </p>
      )}

      {kind === "quote" && (
        <>
          <Segmented
            form={form}
            idPrefix={idPrefix}
            name="customerType"
            legend={t("customerType")}
            options={[
              { value: "private", label: t("private") },
              { value: "business", label: t("business") },
            ]}
          />
          {contact("required", "required")}
          {form.values.customerType === "business" && <Field form={form} idPrefix={idPrefix} name="company" label={t("company")} autoComplete="organization" />}
          <div className="field-row">
            <Field
              form={form}
              idPrefix={idPrefix}
              name="vin"
              label={t("vin")}
              hint={t("vinHint")}
              optional={t("optional")}
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={17}
              mono
              half
            />
            <Field form={form} idPrefix={idPrefix} name="vehicle" label={t("vehicle")} hint={t("vehicleHint")} optional={t("optional")} half />
          </div>
          <Field form={form} idPrefix={idPrefix} as="textarea" name="message" label={t("message")} optional={t("optional")} />
        </>
      )}

      {kind === "compatibility" && (
        <>
          <Field form={form} idPrefix={idPrefix} name="vin" label={t("vin")} hint={t("vinOrCar")} autoCapitalize="characters" spellCheck={false} maxLength={17} mono />
          <div className="field-row">
            <Field form={form} idPrefix={idPrefix} name="make" label={t("make")} autoComplete="off" half />
            <Field form={form} idPrefix={idPrefix} name="model" label={t("model")} autoComplete="off" half />
          </div>
          <div className="field-row">
            <Field form={form} idPrefix={idPrefix} name="year" label={t("year")} inputMode="numeric" maxLength={4} optional={t("optional")} half />
            <Field
              form={form}
              idPrefix={idPrefix}
              name="engineCode"
              label={t("currentCode")}
              hint={t("engineCodeHint")}
              optional={t("optional")}
              autoCapitalize="characters"
              spellCheck={false}
              half
            />
          </div>
          {contact("optional", "optional")}
          <Field form={form} idPrefix={idPrefix} as="textarea" name="message" label={t("message")} optional={t("optional")} />
          <p className="form-note">{t("fitNote")}</p>
        </>
      )}

      {kind === "sourcing" && (
        <>
          <div className="field-row">
            <Field form={form} idPrefix={idPrefix} name="engineCode" label={t("engineCodeOrPart")} hint={t("engineCodeHint")} autoCapitalize="characters" spellCheck={false} half />
            <Field form={form} idPrefix={idPrefix} as="select" name="partType" label={t("partType")} half>
              {(["unsure", "complete_engine", "long_block", "short_block", "cylinder_head", "crankshaft", "components"] as const).map((p) => (
                <option key={p} value={p}>
                  {t(`partTypes.${p}`)}
                </option>
              ))}
            </Field>
          </div>
          <div className="field-row">
            <Field form={form} idPrefix={idPrefix} name="vehicle" label={t("vehicle")} hint={t("vehicleHint")} half />
            <Field form={form} idPrefix={idPrefix} name="vin" label={t("vin")} optional={t("optional")} autoCapitalize="characters" spellCheck={false} maxLength={17} mono half />
          </div>
          <Segmented
            form={form}
            idPrefix={idPrefix}
            name="customerType"
            legend={t("customerType")}
            options={[
              { value: "private", label: t("private") },
              { value: "business", label: t("business") },
            ]}
          />
          {contact("optional", "optional")}
          <Field form={form} idPrefix={idPrefix} as="textarea" name="message" label={t("message")} optional={t("optional")} />
        </>
      )}

      {kind === "trade" && (
        <>
          <div className="field-row">
            <Field form={form} idPrefix={idPrefix} name="company" label={t("company")} autoComplete="organization" required half />
            <Field form={form} idPrefix={idPrefix} name="vatId" label={t("vatId")} hint={t("vatIdHint")} optional={t("optional")} autoCapitalize="characters" mono half />
          </div>
          <div className="field-row">
            <Field form={form} idPrefix={idPrefix} as="select" name="businessType" label={t("businessType")} half>
              {(["workshop", "dealer", "reseller", "fleet", "other"] as const).map((b) => (
                <option key={b} value={b}>
                  {t(`businessTypes.${b}`)}
                </option>
              ))}
            </Field>
            <Field form={form} idPrefix={idPrefix} as="select" name="volume" label={t("volume")} half>
              {(["1-5", "6-20", "21-50", "50+"] as const).map((v) => (
                <option key={v} value={v}>
                  {t("volumeOption", { range: v })}
                </option>
              ))}
            </Field>
          </div>
          {contact("required", "required")}
          <Field form={form} idPrefix={idPrefix} as="textarea" name="message" label={t("tradeMessage")} optional={t("optional")} />
          <p className="form-note">{t("tradeNote")}</p>
        </>
      )}

      {kind === "question" && (
        <>
          {contact("optional", "none")}
          <Field form={form} idPrefix={idPrefix} as="textarea" name="message" label={t("questionMessage")} placeholder={t("questionMessageHint")} required />
        </>
      )}

      {kind === "delivery" && (
        <>
          <div className="field-row">
            <Field form={form} idPrefix={idPrefix} as="select" name="country" label={t("deliveryCountry")} required half>
              {countries}
            </Field>
            <Field form={form} idPrefix={idPrefix} name="destination" label={t("destination")} hint={t("destinationHint")} autoComplete="postal-code" required half />
          </div>
          <Segmented
            form={form}
            idPrefix={idPrefix}
            name="tailLift"
            legend={t("tailLift")}
            options={(["unsure", "yes", "no"] as const).map((v) => ({ value: v, label: t(`tailLiftOptions.${v}`) }))}
          />
          {contact("optional", "none")}
          <Field form={form} idPrefix={idPrefix} as="textarea" name="message" label={t("deliveryMessage")} optional={t("optional")} placeholder={t("deliveryMessageHint")} />
        </>
      )}

      <Checkbox form={form} name="consent" idPrefix={idPrefix}>
        {t.rich("consent", { link: (c) => <a href={lp("/legal/privacy")}>{c}</a> })}
      </Checkbox>
      <Trap form={form} idPrefix={idPrefix} />

      <p id={`${idPrefix}-status`} className="form-count" role="status" aria-live="polite">
        {form.status}
      </p>
      {(form.state === "failed" || form.state === "limited" || form.state === "refused") && (
        <p className="form-status form-status--bad" role="alert">
          {form.state === "failed" ? t("failed", { email: site.contact.email.value }) : t(form.state)}
        </p>
      )}
      <div className="field">
        <SubmitButton state={form.state} label={t(`submit.${kind}`)} sending={t("sending")} block />
      </div>
    </form>
  );
}
