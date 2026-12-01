"use client";

import { useTranslations } from "next-intl";
import { contactSchema, FORM_TOPICS, type ContactTopic } from "@/lib/validation";
import { Checkbox, Field, SubmitButton, Trap, useApiForm } from "@/components/form-kit";

export type EnquiryEngine = { id: string; label: string; href: string };
type Result = { ref: string; duplicate?: boolean };

/** Request types that are about a particular engine or vehicle, so the form asks for both. */
const NEEDS_PART: readonly ContactTopic[] = ["quote", "sourcing", "fitment"];

/**
 * The one enquiry form. Every request type goes to /api/leads as a contact lead with its topic, lands in
 * the admin inbox first, and is then mailed to sales with a copy to the customer.
 */
export function EnquiryForm({
  topic,
  engine,
  defaults,
  email,
}: {
  topic: ContactTopic;
  engine: EnquiryEngine | null;
  defaults: { engineCode: string; vehicle: string };
  email: string;
}) {
  const t = useTranslations("contact");
  const form = useApiForm<typeof contactSchema, Result>({
    schema: contactSchema,
    endpoint: "/api/leads",
    initial: {
      kind: "contact",
      website: "",
      consent: "",
      topic,
      engineId: engine?.id ?? "",
      engineCode: defaults.engineCode,
      vehicle: defaults.vehicle,
      name: "",
      email: "",
      phone: "",
      message: "",
    },
  });

  if (form.state === "sent" && form.result) {
    return (
      <div className="form-done" role="status" aria-live="polite" data-testid="lead-sent" tabIndex={-1} ref={(el) => el?.focus()}>
        <p className="eyebrow">{t("sentLabel")}</p>
        <p className="h2">{t("sentTitle")}</p>
        <p>
          {t("sentRef")} <span className="ref">{form.result.ref}</span>
        </p>
        <p className="muted">{t("sentLine")}</p>
        <p>
          <a className="btn btn--outline btn--sm" href="/contact">
            {t("another")}
          </a>
        </p>
      </div>
    );
  }

  const current = form.values.topic as ContactTopic;
  const attached = form.values.engineId !== "" && engine;
  const askPart = NEEDS_PART.includes(current);

  return (
    <form className="form-grid" onSubmit={form.submit} noValidate data-testid="lead-form-contact" aria-describedby="enquiry-status">
      {attached && (
        <p className="about-listing">
          <span>
            {t("about")} <strong>{engine.label}</strong>
          </span>
          <button type="button" className="about-listing__remove" onClick={() => form.set("engineId", "")}>
            {t("detach")}
          </button>
        </p>
      )}
      <Field form={form} idPrefix="enq" name="name" label={t("name")} autoComplete="name" required />
      <Field form={form} idPrefix="enq" name="email" label={t("email")} type="email" autoComplete="email" inputMode="email" required />
      <Field form={form} idPrefix="enq" name="phone" label={t("phone")} type="tel" autoComplete="tel" inputMode="tel" half />
      <Field form={form} idPrefix="enq" as="select" name="topic" label={t("type")} half>
        {FORM_TOPICS.map((k) => (
          <option key={k} value={k}>
            {t(`types.${k}`)}
          </option>
        ))}
      </Field>
      {askPart && !attached && (
        <Field form={form} idPrefix="enq" name="engineCode" label={t("code")} autoComplete="off" autoCapitalize="characters" spellCheck={false} half />
      )}
      {askPart && (
        <Field form={form} idPrefix="enq" name="vehicle" label={t("vehicle")} placeholder={t("vehicleHint")} autoComplete="off" half={!attached} />
      )}
      <Field form={form} idPrefix="enq" as="textarea" name="message" label={t("message")} placeholder={t("messageHint")} required />
      <Checkbox form={form} name="consent" idPrefix="enq">
        {t.rich("consent", { link: (c) => <a href="/legal/privacy">{c}</a> })}
      </Checkbox>
      <Trap form={form} idPrefix="enq" />

      <p id="enquiry-status" className="sr-only" role="status" aria-live="polite">
        {form.status}
      </p>
      {(form.state === "failed" || form.state === "limited" || form.state === "refused") && (
        <p className="form-status form-status--bad" role="alert">
          {form.state === "failed" ? t("failed", { email }) : t(form.state)}
        </p>
      )}
      <div className="field">
        <SubmitButton state={form.state} label={t("submit")} sending={t("sending")} block />
      </div>
    </form>
  );
}
