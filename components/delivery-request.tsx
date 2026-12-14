"use client";

import { useRef } from "react";
import { useTranslations } from "next-intl";
import { LeadForm } from "@/components/lead-forms";
import { Arrow } from "@/components/icons";
import type { CountryCode } from "@/config/site";

export function DeliveryRequest({ countries, origin }: { countries: { code: CountryCode; name: string }[]; origin?: string }) {
  const t = useTranslations("delivery");
  const choose = useRef<((code: CountryCode) => void) | null>(null);
  return (
    <>
      <section className="band countries" aria-labelledby="countries-h">
        <div className="wrap countries__grid">
          <div>
            <h2 id="countries-h" className="display display--sm">
              {t("countriesTitle")}
            </h2>
            <p className="lead">
              {origin && `${t("countriesFrom", { country: origin })} `}
              {t("countriesNote")}
            </p>
          </div>
          <ul className="countries__list">
            {countries.map(({ code, name }) => (
              <li key={code}>
                <a href="#request" onClick={() => choose.current?.(code)}>
                  <span className="data">{code}</span>
                  <span>{name}</span>
                  <Arrow />
                </a>
              </li>
            ))}
          </ul>
        </div>
      </section>
      <section className="service-request light-panel" id="request" aria-labelledby="request-h">
        <div className="wrap split-form">
          <div className="split-form__intro">
            <h2 id="request-h" className="h2">
              {t("requestTitle")}
            </h2>
            <p>{t("requestLine")}</p>
          </div>
          <LeadForm kind="delivery" idPrefix="dl" chooseCountry={choose} />
        </div>
      </section>
    </>
  );
}
