import { pageAlternates } from "@/lib/seo/alternates";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { publicReviews, publicReviewStats } from "@/lib/reviews/service";
import { ReviewCard, ReviewPolicy, ReviewSummary } from "@/components/reviews";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("reviews");
  return { title: t("metaTitle"), description: t("metaDescription"), alternates: await pageAlternates("/reviews") };
}

export default async function ReviewsPage() {
  const t = await getTranslations("reviews");
  const [reviews, stats] = await Promise.all([publicReviews(200), publicReviewStats()]);
  return (
    <main>
      <div className="wrap reviews-page">
        <header className="page-head seq">
          <h1 className="display display--md" data-seq style={{ ["--d" as string]: "140ms" }}>
            {t("title")}
          </h1>
          <p className="lead" data-seq style={{ ["--d" as string]: "220ms" }}>
            {t("lead")}
          </p>
          {stats.count > 0 && (
            <div data-seq style={{ ["--d" as string]: "280ms" }}>
              <ReviewSummary count={stats.count} average={stats.average} />
            </div>
          )}
        </header>

        <div className="reviews-page__grid">
          {stats.count > 0 ? (
            <ul className="review-list" aria-label={t("listLabel")}>
              {reviews.map((r) => (
                <li key={r.id} data-reveal>
                  <ReviewCard r={r} headingLevel={2} />
                </li>
              ))}
            </ul>
          ) : (
            <div className="review-empty" data-reveal>
              <h2 className="h3">{t("empty.h")}</h2>
              <p className="muted">{t("empty.p")}</p>
            </div>
          )}
          <aside data-reveal>
            <ReviewPolicy />
          </aside>
        </div>
      </div>
    </main>
  );
}
