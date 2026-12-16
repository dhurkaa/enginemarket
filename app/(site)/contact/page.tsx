import { pageAlternates } from "@/lib/seo/alternates";
import type { Metadata } from "next";
import Image from "next/image";
import { brandPhoto } from "@/lib/brand-photos";
import { cutoutFor } from "@/lib/cutouts";
import { getTranslations } from "next-intl/server";
import { getPublicSettings } from "@/lib/settings";
import { engineById } from "@/lib/inventory/public";
import { displayCode, enginePath } from "@/lib/format";
import { CONTACT_TOPICS, type ContactTopic } from "@/lib/validation";
import { EnquiryForm } from "@/components/enquiry-form";
import { pageLocale } from "@/i18n/server";
import { pricingNotes } from "@/lib/pricing-text";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("contact");
  return { title: t("metaTitle"), description: t("metaDescription"), alternates: await pageAlternates("/contact") };
}

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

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
  const e = /^em-\d{4,}$/.test(engineId) ? await engineById(engineId) : null;
  const photo = e?.photos[0];
  const engine = e ? { id: e.id, label: `${e.manufacturer} ${displayCode(e.code)}`, href: enginePath(e), image: photo && (cutoutFor(photo.url)?.url ?? photo.url) } : null;
  const detail = brandPhoto("pistons");
  const settings = await getPublicSettings();
  const email = settings.contact.email;
  const notes = await pricingNotes(await pageLocale());
  const { phone, hours, address } = settings.contact;

  return (
    <main>
      <div className="wrap contact">
        <div className="contact__intro seq">
          <h1 className="display display--md" data-seq style={{ ["--d" as string]: "80ms" }}>
            {t("h1")}
          </h1>
          <p className="lead" data-seq style={{ ["--d" as string]: "180ms" }}>
            {t("lead")}
          </p>
          <div className="contact__photo">
            <Image src={detail.url} alt={detail.alt} fill sizes="(max-width: 900px) 1px, 40vw" />
          </div>
          <div className="points" data-seq style={{ ["--d" as string]: "260ms" }}>
            <h2>{t("pointsTitle")}</h2>
            <dl>
              {(["quotes", "fitment", "workshops"] as const).map((k) => (
                <div key={k}>
                  <dt>{t(`points.${k}.h`)}</dt>
                  <dd>{t(`points.${k}.p`)}</dd>
                </div>
              ))}
            </dl>
          </div>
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

        <section className="form-card light-panel" aria-labelledby="enquiry-h" id="enquiry">
          <div className="form-card__head">
            <h2 id="enquiry-h">{t("formTitle")}</h2>
            <p>{t("formLine")}</p>
            {(topic === "quote" || topic === "delivery") && (
              <p className="prose-sm muted">
                {notes.deliveryNote} {notes.disclaimer}
              </p>
            )}
          </div>
          <EnquiryForm topic={topic} engine={engine} defaults={{ engineCode: one("code").slice(0, 40), vehicle: one("vehicle").slice(0, 200) }} email={email || "us"} />
        </section>
      </div>
    </main>
  );
}
