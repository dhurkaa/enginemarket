import { linker, pageLocale } from "@/i18n/server";
import { pricingNotes } from "@/lib/pricing-text";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getSettings } from "@/lib/settings";
import { isSandbox } from "@/lib/payments";
import { displayCode } from "@/lib/format";
import { readCartIds } from "@/lib/orders/eligibility";
import { quote } from "@/lib/orders/service";
import { CheckoutForm } from "@/components/checkout-form";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("checkout");
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function CheckoutPage() {
  const lp = await linker();
  const t = await getTranslations("checkout");
  const notes = await pricingNotes(await pageLocale());
  const ids = await readCartIds();
  if (!ids.length) redirect(lp("/cart"));
  const s = await getSettings();
  const q = await quote(ids, "", "private", "");
  if (!q.lines.length || !s.ordering.enabled) redirect(lp("/cart"));

  return (
    <main>
      <div className="wrap commerce">
        <header className="page-head seq">
          <h1 className="display display--md" data-seq style={{ ["--d" as string]: "140ms" }}>
            {t("title")}
          </h1>
          {isSandbox() && (
            <p className="disclosure" data-seq="fade" style={{ ["--d" as string]: "220ms" }}>
              <span aria-hidden="true">⚠</span>
              <span>{t("sandbox")}</span>
            </p>
          )}
        </header>
        <CheckoutForm
          lines={q.lines.map((l) => ({ id: l.id, title: l.title.replace(/(\d{6})$/, (c) => displayCode(c)), gross: l.item.gross, vat: l.item.vat }))}
          rates={s.ordering.rates}
          shippingVatRate={s.ordering.shippingVatRate}
          confirmFirst={s.ordering.confirmBeforePayment}
          methods={q.methods}
          holdHours={s.ordering.holdHours}
          unavailable={q.unavailable.length}
          homeCountry={s.ordering.homeCountry}
          foreignConsumersConfirmed={s.ordering.foreignConsumerVat === "confirm"}
          deliveryNote={notes.deliveryNote}
          disclaimer={notes.disclaimer}
        />
      </div>
    </main>
  );
}
