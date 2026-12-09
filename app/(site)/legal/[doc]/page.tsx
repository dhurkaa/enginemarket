import { pageAlternates } from "@/lib/seo/alternates";
import { linker, pageLocale } from "@/i18n/server";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { legal } from "@/content/legal.en";
import { formatDate } from "@/lib/format";

type Props = { params: Promise<{ doc: string }> };
type Doc = keyof typeof legal;

export function generateStaticParams() {
  return Object.keys(legal).map((doc) => ({ doc }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { doc } = await params;
  const d = legal[doc as Doc];
  if (!d) return {};
  return { title: d.title, description: d.description, alternates: await pageAlternates(`/legal/${doc}`) };
}

export default async function LegalPage({ params }: Props) {
  const locale = await pageLocale();
  const lp = await linker();
  const { doc } = await params;
  const d = legal[doc as Doc];
  if (!d) notFound();
  const t = await getTranslations("legal");
  const tc = await getTranslations("common");
  return (
    <main>
      <div className="wrap">
        <header className="page-head enter">
          <h1 className="display display--md" lang="en" style={{ ["--i" as string]: 1 }}>
            {d.title}
          </h1>
          <p className="lead" lang="en" style={{ ["--i" as string]: 2 }}>
            {d.description}
          </p>
        </header>
        <div className="legal">
          <div style={{ display: "grid", alignContent: "start", gap: 14 }}>
            <p className="muted" style={{ fontSize: "0.875rem" }}>
              {t("updated", { date: formatDate(d.updated, locale) })}
            </p>
            <nav aria-label={t("other")}>
              {(Object.keys(legal) as Doc[]).map((k) => (
                <a key={k} href={lp(`/legal/${k}`)} aria-current={k === doc}>
                  {legal[k].title}
                </a>
              ))}
            </nav>
          </div>
          <article lang="en">
            {locale !== "en" && (
              <p className="draft-note" lang={locale} data-testid="english-only">
                {tc("englishOnlyLegal")}
              </p>
            )}
            {!d.reviewed && (
              <p className="draft-note" data-testid="legal-draft">
                {t("draft")}
              </p>
            )}
            {d.sections.map((s) => (
              <section key={s.h}>
                <h2>{s.h}</h2>
                {s.p.map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
                {s.list && (
                  <ul>
                    {s.list.map((li) => (
                      <li key={li}>{li}</li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </article>
        </div>
      </div>
    </main>
  );
}
