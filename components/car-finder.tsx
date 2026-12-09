"use client";

import { useLinker } from "@/i18n/link";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Chevron } from "@/components/icons";
import type { CarMake } from "@/lib/inventory/car-tree";

/**
 * Make → series → model, in three columns. Each model names the engine it was built with at the factory and
 * links to our listings for it, or to a sourcing request when we hold none. It never claims a fit: the
 * exact version is confirmed against the VIN.
 */
export function CarFinder({ makes }: { makes: CarMake[] }) {
  const lp = useLinker();
  const t = useTranslations("home.finder");
  const [make, setMake] = useState(makes[0]?.make ?? "");
  const current = makes.find((m) => m.make === make) ?? makes[0];
  const [group, setGroup] = useState(current?.groups[0]?.name ?? "");
  if (!current) return null;
  const currentGroup = current.groups.find((g) => g.name === group) ?? current.groups[0];
  const groupName = (name: string) => name || t("otherModels");

  return (
    <div className="car-finder">
      <div className="car-finder__col" role="group" aria-label={t("make")}>
        <p className="label">{t("make")}</p>
        <ul>
          {makes.map((m) => (
            <li key={m.make}>
              <button
                type="button"
                aria-pressed={m.make === current.make}
                onClick={() => {
                  setMake(m.make);
                  setGroup(m.groups[0]?.name ?? "");
                }}
              >
                {m.make}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="car-finder__col" role="group" aria-label={t("series")}>
        <p className="label">{t("series")}</p>
        <ul>
          {current.groups.map((g) => (
            <li key={g.name}>
              <button type="button" aria-pressed={g.name === currentGroup.name} onClick={() => setGroup(g.name)}>
                {groupName(g.name)}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="car-finder__col car-finder__col--models" aria-live="polite">
        <p className="label">{t("model")}</p>
        <ul>
          {currentGroup.cars.map((c) => (
            <li key={c.id}>
              <a href={lp(c.href)}>
                <span className="car-finder__name">
                  {c.label}
                  {c.chassis && <span className="data"> {c.chassis}</span>}
                </span>
                <span className="car-finder__engine">{t("builtWith", { family: c.family })}</span>
                <span className={`car-finder__count${c.count ? "" : " car-finder__count--source"}`}>
                  {c.count ? t("listings", { count: c.count }) : t("source")}
                  <Chevron size={11} />
                </span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
