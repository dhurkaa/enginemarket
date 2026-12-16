import { ProfileSequence } from "./profile-sequence";
import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { linker, pageLocale } from "@/i18n/server";
import { displayCode, enginePath, formatCc, formatEur, splitFamily } from "@/lib/format";
import { cutoutFor } from "@/lib/cutouts";
import type { PublicEngine } from "@/lib/inventory/types";
import { Arrow } from "./icons";

// Each plate pairs a whole-engine view with a detail from that same published listing.
const sequence = [
  ["em-0024", "02", "05"],
  ["em-0003", "09", "06"],
  ["em-0023", "03", "11"],
] as const;

export async function EngineProfiles({ items }: { items: PublicEngine[] }) {
  const [t, s, lp, locale] = await Promise.all([getTranslations("home.studio"), getTranslations("specs"), linker(), pageLocale()]);
  const [tp, tpr] = await Promise.all([getTranslations("pdp"), getTranslations("pricing")]);
  const profiles = sequence.flatMap(([id, wide, detail]) => {
    const engine = items.find((e) => e.id === id);
    const full = engine?.photos.find((p) => p.url === "/engines/" + id + "/" + wide + ".jpg");
    const close = engine?.photos.find((p) => p.url === "/engines/" + id + "/" + detail + ".jpg");
    const cut = full && cutoutFor(full.url);
    return engine && full && cut && close ? [{ engine, full, cut, close }] : [];
  });
  if (!profiles.length) return null;
  return (
    <section className="profiles" aria-labelledby="profiles-h">
      <div className="wrap">
        <header>
          <h2 className="display display--sm" id="profiles-h">
            {t("title")}
          </h2>
          <p>{t("note")}</p>
        </header>
        <ProfileSequence>
          {profiles.map(({ engine: e, full, cut, close }, i) => (
            <article key={e.id} className="profile">
              <a href={lp(enginePath(e))} data-engine-link className="profile__photo" aria-label={e.manufacturer + " " + displayCode(e.code)}>
                <span data-engine-photo>
                  <Image src={cut.url} alt={full.alt} fill sizes="(max-width: 760px) 94vw, 50vw" />
                </span>
              </a>
              <div className="profile__copy">
                <p className="profile__maker">
                  <span className="data">0{i + 1}</span>
                  {e.manufacturer}
                </p>
                <h3 className="data">{displayCode(e.code)}</h3>
                <p className="profile__family">{splitFamily(e.family).detail}</p>
                <dl>
                  {e.displacementCc.value != null && (
                    <div>
                      <dt>{s("displacement")}</dt>
                      <dd>{formatCc(e.displacementCc.value, locale)}</dd>
                    </div>
                  )}
                  {e.fuel.value && (
                    <div>
                      <dt>{s("fuelLabel")}</dt>
                      <dd>{s("fuel." + e.fuel.value)}</dd>
                    </div>
                  )}
                  {(e.price || e.startingPriceCents != null) && (
                    <div>
                      <dt>{e.price ? tp("price") : tpr("startingFrom")}</dt>
                      <dd className="data">{formatEur(e.price ? e.price.amountEur : e.startingPriceCents! / 100, locale)}</dd>
                    </div>
                  )}
                </dl>
                <a className="profile__detail" href={lp(enginePath(e))}>
                  <span data-reveal="curtain">
                    <Image src={close.url} alt={close.alt} fill sizes="(max-width: 760px) 38vw, 180px" />
                  </span>
                  {t("view")}
                  <Arrow size={20} />
                </a>
              </div>
            </article>
          ))}
        </ProfileSequence>
      </div>
    </section>
  );
}
