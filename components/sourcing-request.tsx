"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { LeadForm } from "@/components/lead-forms";

/**
 * The sourcing panel: first the two facts that start a search (engine code or part, vehicle), then, on
 * "Continue enquiry", the full request in the same panel with those two filled in. Without scripts the
 * first step submits to /sourcing?step=2, which renders the full form already filled.
 */
export function SourcingRequest({ code, vehicle, step }: { code: string; vehicle: string; step: 1 | 2 }) {
  const t = useTranslations("sourcing");
  const [s, setS] = useState({ step, code, vehicle });

  if (s.step === 2)
    return (
      <div className="sourcing-full">
        <LeadForm kind="sourcing" idPrefix="src" defaults={{ engineCode: s.code, vehicle: s.vehicle }} />
      </div>
    );

  return (
    <form
      className="inline-form"
      action="/sourcing#request"
      method="get"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        setS({ step: 2, code: String(fd.get("code") ?? ""), vehicle: String(fd.get("vehicle") ?? "") });
        // the first field of the full form takes the focus once it is there
        window.setTimeout(() => document.getElementById("src-name")?.focus(), 30);
      }}
    >
      <input type="hidden" name="step" value="2" />
      <div>
        <label htmlFor="src-code">{t("code")}</label>
        <input id="src-code" name="code" defaultValue={s.code} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder={t("codeHint")} maxLength={40} />
      </div>
      <div>
        <label htmlFor="src-vehicle">{t("vehicle")}</label>
        <input id="src-vehicle" name="vehicle" defaultValue={s.vehicle} autoComplete="off" placeholder={t("vehicleHint")} maxLength={200} />
      </div>
      <button className="btn btn--red" type="submit">
        {t("continue")}
      </button>
    </form>
  );
}
