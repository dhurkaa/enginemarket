"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { z } from "zod";
import { fieldErrors, type FieldErrors } from "@/lib/validation";
import { track } from "@/components/analytics";

export type SendState = "idle" | "sending" | "sent" | "failed" | "limited" | "refused";

export function useApiForm<S extends z.ZodTypeAny, R = unknown>(opts: {
  schema: S;
  endpoint: string;
  initial: Record<string, string>;
  onSent?: (result: R) => void;
  handle?: (status: number, body: Record<string, unknown>) => boolean;
}) {
  const [values, setValues] = useState<Record<string, string>>(opts.initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [state, setState] = useState<SendState>("idle");
  const [result, setResult] = useState<R | null>(null);
  const busy = useRef(false);
  const started = useRef(0);
  const te = useTranslations("errors");
  const locale = useLocale();

  useEffect(() => {
    started.current = Date.now();
  }, []);

  const set = useCallback(
    (name: string, value: string) => {
      setValues((v) => {
        const next = { ...v, [name]: value };
        setErrors((errs) => {
          if (!errs[name]) return errs;
          const parsed = opts.schema.safeParse(next);
          const rest = { ...errs };
          const now = parsed.success ? {} : fieldErrors(parsed.error);
          if (now[name]) rest[name] = now[name];
          else delete rest[name];
          return rest;
        });
        return next;
      });
    },
    [opts.schema],
  );

  const submit = useCallback(
    async (e?: React.FormEvent<HTMLFormElement>) => {
      e?.preventDefault();
      const formEl = e?.currentTarget ?? null;
      if (busy.current) return;
      const payload = { ...values, startedAt: String(started.current), locale };
      const parsed = opts.schema.safeParse(payload);
      if (!parsed.success) {
        const errs = fieldErrors(parsed.error);
        setErrors(errs);
        focusFirstError(formEl, errs);
        return;
      }
      busy.current = true;
      setErrors({});
      setState("sending");
      try {
        const res = await fetch(opts.endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(payload),
        });
        const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (res.status === 422 && body.errors) {
          const errs = body.errors as FieldErrors;
          setErrors(errs);
          setState("idle");
          focusFirstError(formEl, errs);
          return;
        }
        if (opts.handle?.(res.status, body)) {
          setState("idle");
          return;
        }
        if (res.status === 429) return setState("limited");
        if (res.status === 400 && body.error === "refused") {
          started.current = Date.now() - 60_000;
          return setState("refused");
        }
        if (!res.ok) throw new Error(String(res.status));
        setResult(body as R);
        setState("sent");
        // Statistics, if the visitor agreed to them: which kind of form, never what was typed into it.
        if (opts.endpoint === "/api/leads") track("Enquiry sent", { kind: String((payload as Record<string, string>).kind ?? "") });
        if (opts.endpoint === "/api/orders") track("Order placed", { method: String((payload as Record<string, string>).paymentMethod ?? "") });
        opts.onSent?.(body as R);
      } catch {
        setState("failed");
      } finally {
        busy.current = false;
      }
    },
    [opts, values, locale],
  );

  const errorCount = Object.keys(errors).length;
  const status = errorCount ? te("count", { count: errorCount }) : "";
  return { values, set, errors, state, setState, status, result, submit };
}

// Focus the first control in reading order, even if the server validates keys in a different order.
function focusFirstError(form: HTMLFormElement | null, errors: FieldErrors) {
  if (!form) return;
  for (const control of form.elements) {
    if ((control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement || control instanceof HTMLSelectElement) && errors[control.name]) {
      control.focus();
      break;
    }
  }
}

type FormLike = { values: Record<string, string>; set: (n: string, v: string) => void; errors: FieldErrors };

type FieldProps = {
  form: FormLike;
  name: string;
  label: string;
  hint?: string;
  optional?: string;
  idPrefix: string;
  full?: boolean;
  half?: boolean;
  mono?: boolean;
  as?: "input" | "textarea" | "select";
  children?: ReactNode;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "form" | "name" | "value" | "onChange">;

export function Field({ form, name, label, hint, optional, idPrefix, full, half, mono, as = "input", children, ...rest }: FieldProps) {
  const te = useTranslations("errors");
  const id = `${idPrefix}-${name}`;
  const err = form.errors[name];
  const describedBy = [hint ? `${id}-hint` : "", err ? `${id}-err` : ""].filter(Boolean).join(" ") || undefined;
  const common = {
    id,
    name,
    value: form.values[name] ?? "",
    "aria-invalid": err ? true : undefined,
    "aria-describedby": describedBy,
  } as const;
  return (
    <div className={`field${full ? " field--full" : ""}${half ? " field--half" : ""}`}>
      <label htmlFor={id}>
        {label}
        {rest.required && (
          <span className="field__req" aria-hidden="true">
            {" "}
            *
          </span>
        )}
        {optional && <span className="field__opt"> ({optional})</span>}
      </label>
      {as === "textarea" ? (
        <textarea
          {...common}
          required={rest.required}
          placeholder={rest.placeholder}
          className="textarea"
          rows={4}
          maxLength={4000}
          onChange={(e) => form.set(name, e.target.value)}
        />
      ) : as === "select" ? (
        <select {...common} required={rest.required} autoComplete={rest.autoComplete} className="select" onChange={(e) => form.set(name, e.target.value)}>
          {children}
        </select>
      ) : (
        <input {...rest} {...common} className={`input${mono ? " input--mono" : ""}`} onChange={(e) => form.set(name, e.target.value)} />
      )}
      {hint && (
        <span className="field__hint" id={`${id}-hint`}>
          {hint}
        </span>
      )}
      {err && (
        <p className="field__error" id={`${id}-err`}>
          {te(err)}
        </p>
      )}
    </div>
  );
}

export function Segmented({
  form,
  name,
  legend,
  options,
  idPrefix,
}: {
  form: FormLike;
  name: string;
  legend: string;
  options: { value: string; label: string }[];
  idPrefix: string;
}) {
  const te = useTranslations("errors");
  const err = form.errors[name];
  return (
    <fieldset className="field field--full" style={{ border: 0, padding: 0, margin: 0 }} aria-describedby={err ? `${idPrefix}-${name}-err` : undefined}>
      <legend className="field__label" style={{ marginBottom: 6 }}>
        {legend}
      </legend>
      <div className="segmented" role="radiogroup" aria-label={legend}>
        {options.map((o) => (
          <label key={o.value}>
            <input type="radio" name={name} value={o.value} checked={form.values[name] === o.value} onChange={() => form.set(name, o.value)} />
            {o.label}
          </label>
        ))}
      </div>
      {err && (
        <p className="field__error" id={`${idPrefix}-${name}-err`}>
          {te(err)}
        </p>
      )}
    </fieldset>
  );
}

export function Checkbox({ form, name, idPrefix, children }: { form: FormLike; name: string; idPrefix: string; children: ReactNode }) {
  const te = useTranslations("errors");
  const id = `${idPrefix}-${name}`;
  const err = form.errors[name];
  return (
    <div className="field field--full">
      <label className="check" htmlFor={id}>
        <input
          id={id}
          name={name}
          type="checkbox"
          checked={form.values[name] === "true"}
          aria-invalid={err ? true : undefined}
          aria-describedby={err ? `${id}-err` : undefined}
          onChange={(e) => form.set(name, e.target.checked ? "true" : "")}
        />
        <span>{children}</span>
      </label>
      {err && (
        <p className="field__error" id={`${id}-err`}>
          {te(err)}
        </p>
      )}
    </div>
  );
}

export function Trap({ form, idPrefix }: { form: FormLike; idPrefix: string }) {
  return (
    <div className="trap" aria-hidden="true">
      <label htmlFor={`${idPrefix}-website`}>Website</label>
      <input id={`${idPrefix}-website`} name="website" tabIndex={-1} autoComplete="off" value={form.values.website ?? ""} onChange={(e) => form.set("website", e.target.value)} />
    </div>
  );
}

export function SubmitButton({ state, label, sending, block }: { state: SendState; label: string; sending: string; block?: boolean }) {
  const busy = state === "sending";
  return (
    <button className={`btn btn--red${block ? " btn--block" : ""}`} type="submit" aria-live="polite" aria-disabled={busy} data-state={state}>
      {busy ? (
        <>
          <span className="spinner" aria-hidden="true" />
          {sending}
        </>
      ) : (
        label
      )}
    </button>
  );
}
