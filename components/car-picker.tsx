"use client";

import Image from "next/image";
import { useState, type KeyboardEvent } from "react";
import { useTranslations } from "next-intl";
import { useLinker, usePageLocale } from "@/i18n/link";
import { formatEur } from "@/lib/format";
import { Arrow, Chevron } from "@/components/icons";
import type { CarMake } from "@/lib/inventory/car-tree";
import type { EngineSummary } from "@/lib/inventory/summary";

export type Preview = Pick<EngineSummary, "code" | "photo" | "href" | "kind" | "maker" | "priceEur" | "startingFromEur">;

/** Arrow keys select within a column. Tab and the model links still work as usual. */
function moveSelection(event: KeyboardEvent<HTMLUListElement>) {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
  const index = buttons.indexOf(event.target as HTMLButtonElement);
  if (index < 0) return;
  const last = buttons.length - 1;
  const keys: Record<string, number> = { ArrowUp: index - 1, ArrowLeft: index - 1, ArrowRight: index + 1, ArrowDown: index + 1, Home: 0, End: last };
  const next = keys[event.key];
  if (next == null) return;
  event.preventDefault();
  const target = buttons[Math.min(last, Math.max(0, next))];
  target.focus();
  target.click();
}

export function CarPicker({ makes, previews }: { makes: CarMake[]; previews: Record<string, Preview> }) {
  const lp = useLinker();
  const locale = usePageLocale();
  const t = useTranslations("home.finder");
  const tk = useTranslations("kind");
  const tl = useTranslations("shortlist");
  const tpr = useTranslations("pricing");
  const [make, setMake] = useState(makes[0]?.make ?? "");
  const [group, setGroup] = useState<string | null>(null);
  const [model, setModel] = useState("");
  const current = makes.find((m) => m.make === make) ?? makes[0];
  if (!current?.groups.length) return null;
  const series = current.groups.find((g) => g.name === group) ?? current.groups[0];
  const focused = series.cars.find((car) => car.id === model) ?? series.cars[0];
  const sample = focused?.count ? previews[focused.family] : null;

  return (
    <div className="car-finder">
      <div className="car-finder__col" role="group" aria-label={t("make")}>
        <p className="label">
          <span aria-hidden>01</span>
          {t("make")}
        </p>
        <ul onKeyDown={moveSelection}>
          {makes.map((m) => (
            <li key={m.make}>
              <button
                type="button"
                aria-pressed={m.make === current.make}
                onClick={() => {
                  setMake(m.make);
                  setGroup(m.groups[0]?.name ?? "");
                  setModel("");
                }}
              >
                {m.make}
                <Chevron size={14} />
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="car-finder__col" role="group" aria-label={t("series")}>
        <p className="label">
          <span aria-hidden>02</span>
          {t("series")}
        </p>
        <ul key={current.make} onKeyDown={moveSelection}>
          {current.groups.map((g) => (
            <li key={g.name}>
              <button
                type="button"
                aria-pressed={g.name === series.name}
                onClick={() => {
                  setGroup(g.name);
                  setModel("");
                }}
              >
                {g.name || t("otherModels")}
                <Chevron size={14} />
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="car-finder__col car-finder__col--models">
        <p className="label">
          <span aria-hidden>03</span>
          {t("model")}
        </p>
        <div className="car-finder__models" aria-live="polite">
          <ul key={current.make + "/" + series.name}>
            {series.cars.map((car) => (
              <li key={car.id}>
                <a
                  href={lp(car.href)}
                  data-selected={car === focused}
                  onPointerEnter={(event) => {
                    if (event.pointerType === "mouse") setModel(car.id);
                  }}
                  onFocus={() => setModel(car.id)}
                >
                  <span className="car-finder__name">{car.label}</span>
                  <span className="car-finder__engine">{t("builtWith", { family: car.family })}</span>
                  {(car.chassis || car.years) && <span className="car-finder__chassis data">{[car.chassis, car.years].filter(Boolean).join(" · ")}</span>}
                  <span className="car-finder__count">
                    {car.count ? t("listings", { count: car.count }) : t("source")}
                    <Arrow size={18} />
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {sample?.photo ? (
        <a key={sample.href} className="car-finder__preview" href={lp(sample.href)} data-engine-link>
          <span data-engine-photo>
            <Image src={sample.photo.src} alt={sample.photo.alt} loading="lazy" fill sizes="(max-width: 960px) 0px, 330px" />
          </span>
          <span>
            {sample.maker}
            {sample.kind && " · " + tk(sample.kind)}
          </span>
          <strong className="data">{sample.code}</strong>
          {(sample.priceEur != null || sample.startingFromEur != null) && (
            <span className="car-finder__price data">
              {sample.priceEur != null ? formatEur(sample.priceEur, locale) : tpr("from", { price: formatEur(sample.startingFromEur!, locale) })}
            </span>
          )}
          <span className="car-finder__open">
            {tl("openListing")}
            <Arrow size={20} />
          </span>
        </a>
      ) : (
        <div className="car-finder__preview">
          <strong>{focused?.family}</strong>
          <span>{t("confirm")}</span>
        </div>
      )}
    </div>
  );
}
