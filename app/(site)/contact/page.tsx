import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { getSettings } from "@/lib/settings";
import { getPublicEngineById } from "@/lib/inventory/repo";
import { displayCode, enginePath } from "@/lib/format";
import { CONTACT_TOPICS, type ContactTopic } from "@/lib/validation";
import { EnquiryForm } from "@/components/enquiry-form";
import { Tile } from "@/components/site-ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("contact");
  return { title: t("metaTitle"), description: t("metaDescription"), alternates: { canonical: "/contact" } };
}

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * Every "Request a quote", "Check compatibility", "Ask about …" and "Continue enquiry" button lands here
 * with ?type= (and ?engine= from a listing, ?code= and ?vehicle= from the sourcing form), so the form opens
 * already set for that request.
 */
export default async function ContactPage({ searchParams }: Props) {
  const t = await getTranslations("contact");
  const sp = await searchParams;
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
  };
  const type = one("type");
  const topic: ContactTopic = (CONTACT_TOPICS as readonly string[]).includes(type) ? (type as ContactTopic) : "general";
  const engineId = one("engine");
  const e = /^em-\d{4,}$/.test(engineId) ? await getPublicEngineById(engineId) : null;
  const engine = e ? { id: e.id, label: `${e.manufacturer} ${displayCode(e.code)}`, href: enginePath(e) } : null;
  const settings = await getSettings();
  const email = settings.contact.email;
  const { phone, hours, address } = settings.contact;

  return (
    <main>
      <div className="wrap contact">
        <div className="contact__intro seq">
          <p className="eyebrow" data-seq style={{ ["--d" as string]: "80ms" }}>
            {t("eyebrow")}
          </p>
          <h1 className="display display--md" data-seq style={{ ["--d" as string]: "140ms" }}>
            {t("h1")}
          </h1>
          <p className="lead" data-seq style={{ ["--d" as string]: "240ms" }}>
            {t("lead")}
          </p>
          <ul className="points" aria-label={t("pointsTitle")} data-seq style={{ ["--d" as string]: "320ms" }}>
            <li>
              <Tile glyph="target" />
              <h2>{t("points.quotes.h")}</h2>
              <p>{t("points.quotes.p")}</p>
            </li>
            <li>
              <Tile glyph="diamond" />
              <h2>{t("points.fitment.h")}</h2>
              <p>{t("points.fitment.p")}</p>
            </li>
            <li>
              <Tile glyph="hatch" />
              <h2>{t("points.workshops.h")}</h2>
              <p>{t("points.workshops.p")}</p>
            </li>
          </ul>
          {(email || phone || hours || address) && (
            <dl className="contact__facts" data-seq style={{ ["--d" as string]: "420ms" }}>
              {email && (
                <div>
                  <dt>{t("factEmail")}</dt>
                  <dd>
                    <a href={`mailto:${email}`}>{email}</a>
                  </dd>
                </div>
              )}
              {phone && (
                <div>
                  <dt>{t("factPhone")}</dt>
                  <dd>
                    <a href={`tel:${phone.replace(/[^+\d]/g, "")}`}>{phone}</a>
                  </dd>
                </div>
              )}
              {hours && (
                <div>
                  <dt>{t("factHours")}</dt>
                  <dd>{hours}</dd>
                </div>
              )}
              {address && (
                <div>
                  <dt>{t("factAddress")}</dt>
                  <dd>{address}</dd>
                </div>
              )}
            </dl>
          )}
        </div>

        <section className="form-card seq-card" aria-labelledby="enquiry-h" id="enquiry">
          <div className="form-card__head">
            <h2 id="enquiry-h">{t("formTitle")}</h2>
            <p>{t("formLine")}</p>
          </div>
          <EnquiryForm topic={topic} engine={engine} defaults={{ engineCode: one("code").slice(0, 40), vehicle: one("vehicle").slice(0, 200) }} email={email || "us"} />
        </section>
      </div>
    </main>
  );
}
