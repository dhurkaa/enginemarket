import { getSettings } from "@/lib/settings";
import { mailerMode, salesInbox } from "@/lib/mailer";
import { cardProvider } from "@/lib/payments";
import { paymentMethods } from "@/lib/orders/eligibility";
import { settingsAction } from "../../order-actions";
import { requirePermission, requireSession, stepUpFresh } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatIban } from "@/lib/format";
import { site } from "@/config/site";
import { StepUp } from "../step-up";
import en from "@/messages/en.json";
import de from "@/messages/de.json";
import cs from "@/messages/cs.json";
import sk from "@/messages/sk.json";

/** The built-in wording, shown as each field's placeholder so the team sees what "empty" means. */
const defaultPricingTexts = Object.fromEntries(
  Object.entries({ en, de, cs, sk }).map(([l, m]) => [l, { disclaimer: m.pricing.disclaimer, deliveryNote: m.pricing.deliveryNote }]),
) as Record<"en" | "de" | "cs" | "sk", { disclaimer: string; deliveryNote: string }>;

export const metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

function Status({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      <span className={`chip ${ok ? "chip--plain" : "chip--warn"}`}>{ok ? "ready" : "to do"}</span>
      <span>{children}</span>
    </li>
  );
}

export default async function SettingsPage({ searchParams }: Props) {
  const sp = await searchParams;
  const user = await requirePermission("settings.read");
  const session = await requireSession();
  const mayWrite = can(user.role, "settings.write");
  const mayBank = can(user.role, "settings.bank");
  const s = await getSettings();
  const card = cardProvider();
  const methods = paymentMethods(s);
  const rates = Object.entries(s.ordering.rates)
    .map(([c, v]) => `${c} = ${v}`)
    .join("\n");
  const field = (name: string, label: string, value: string, hint?: string, mono = false) => (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      <input id={name} name={name} className={`input${mono ? " input--mono" : ""}`} defaultValue={value} />
      {hint && <span className="field__hint">{hint}</span>}
    </div>
  );

  return (
    <div className="grid gap-6">
      <div className="admin-head">
        <div>
          <p className="label">Settings</p>
          <h1 className="h2">Business details and ordering</h1>
        </div>
      </div>
      {sp.saved && (
        <p className="notice notice--ok" role="status">
          <span style={{ gridColumn: "1 / -1" }}>Saved: {sp.saved}.</span>
        </p>
      )}
      {sp.error && (
        <p className="notice notice--alert" role="alert">
          <span style={{ gridColumn: "1 / -1" }}>{sp.error}</span>
        </p>
      )}
      {!mayWrite && (
        <p className="notice" role="status">
          <span style={{ gridColumn: "1 / -1" }}>Read only: your role can see the settings but not change them.</span>
        </p>
      )}

      <section className="admin-card grid gap-3">
        <h2 className="h4">Launch status</h2>
        <ul className="grid gap-2" style={{ fontSize: "0.875rem" }}>
          <Status ok={mailerMode() !== "console" && Boolean(salesInbox())}>
            Email: {mailerMode() === "console" ? "no provider (RESEND_API_KEY or SMTP_HOST) — mails are printed to the server log, not sent" : `via ${mailerMode()}`}
            {salesInbox() ? `, sales inbox ${salesInbox()}` : ", MAIL_TO not set"}.
          </Status>
          <Status ok={card?.name === "stripe"}>
            Card payments:{" "}
            {card?.name === "stripe"
              ? "Stripe configured"
              : card?.name === "sandbox"
                ? "SANDBOX (test only, no money moves) — set STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET for real payments"
                : "not configured (STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET)"}
            .
          </Status>
          <Status ok={Boolean(s.bank.iban)}>Bank transfer: {s.bank.iban ? "IBAN set" : "add the IBAN below to offer it"}.</Status>
          <Status ok={Boolean(s.company.legalName && s.company.street && s.company.registerNumber)}>Company details for the imprint and invoices.</Status>
          <Status ok={s.ordering.enabled && methods.length > 0}>
            Direct ordering: {s.ordering.enabled ? (methods.length ? "on" : "on, but no payment method is available") : "off — listings are quoted by hand"}.
          </Status>
        </ul>
      </section>

      <form action={settingsAction} className="admin-card grid gap-4" id="ordering">
        <input type="hidden" name="section" value="ordering" />
        <h2 className="h4">Ordering</h2>
        <p className="prose-sm">
          Only listings that are published, in stock, with a verified price and verified VAT can be bought. Confirm prices, VAT handling, the terms of sale and delivery with the
          business before switching this on.
        </p>
        <label className="check">
          <input type="checkbox" name="enabled" defaultChecked={s.ordering.enabled} />
          <span>Allow direct ordering of eligible listings</span>
        </label>
        <label className="check">
          <input type="checkbox" name="confirmBeforePayment" defaultChecked={s.ordering.confirmBeforePayment} />
          <span>Confirm fitment and delivery by hand before the customer pays (recommended)</span>
        </label>
        <div className="grid gap-4 md:grid-cols-2">
          {field("holdHours", "Hold units for (hours)", String(s.ordering.holdHours), "How long an unpaid order keeps its engine")}
          {field("shippingVatRate", "VAT rate on delivery (%)", String(Math.round(s.ordering.shippingVatRate * 1000) / 10))}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="field">
            <label htmlFor="homeCountry">VAT home country</label>
            <select id="homeCountry" name="homeCountry" className="select" defaultValue={s.ordering.homeCountry}>
              {site.countries.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <span className="field__hint">Where the business is registered for VAT. Business buyers elsewhere with a VAT ID are always confirmed by hand.</span>
          </div>
          <div className="field">
            <label htmlFor="foreignConsumerVat">Private buyers in other countries</label>
            <select id="foreignConsumerVat" name="foreignConsumerVat" className="select" defaultValue={s.ordering.foreignConsumerVat}>
              <option value="origin">Charge the home VAT rate</option>
              <option value="confirm">Confirm by hand (destination rate, OSS)</option>
            </select>
            <span className="field__hint">Ask the accountant. Above the EU distance-selling threshold the buyer&apos;s country rate applies.</span>
          </div>
        </div>
        <div className="field">
          <label htmlFor="rates">Confirmed delivery prices incl. VAT, one country per line</label>
          <textarea id="rates" name="rates" className="textarea input--mono" rows={5} defaultValue={rates} placeholder={"SK = 120\nCZ = 150"} />
          <span className="field__hint">Country code = euros. A country without a line is priced by hand after the order. Never enter a price the carrier has not confirmed.</span>
        </div>
        <button className="btn" type="submit" disabled={!mayWrite}>
          Save ordering
        </button>
      </form>

      {mayBank ? (
        <section className="admin-card grid gap-4" id="bank">
          <h2 className="h4">Bank transfer</h2>
          <p className="prose-sm">
            The account customers pay into. Changing it needs your password again; every owner and the sales inbox are emailed, and orders already placed keep the account they were
            given.
          </p>
          <StepUp fresh={stepUpFresh(session)} back="/admin/settings" what="change the bank account" />
          <form action={settingsAction} className="grid gap-4">
            <input type="hidden" name="section" value="bank" />
            <div className="grid gap-4 md:grid-cols-2">
              {field("holder", "Account holder", s.bank.holder)}
              {field("bankName", "Bank", s.bank.bankName)}
              {field("iban", "IBAN", s.bank.iban, undefined, true)}
              {field("bic", "BIC", s.bank.bic, undefined, true)}
            </div>
            <button className="btn" type="submit" disabled={!stepUpFresh(session)}>
              Save bank details
            </button>
          </form>
        </section>
      ) : (
        <section className="admin-card grid gap-2" id="bank">
          <h2 className="h4">Bank transfer</h2>
          <p className="prose-sm">
            {s.bank.iban ? `Customers pay into ${formatIban(s.bank.iban).slice(0, 4)} … ${s.bank.iban.slice(-4)}.` : "No account set."} Only an owner can change it.
          </p>
        </section>
      )}

      <form action={settingsAction} className="admin-card grid gap-4">
        <input type="hidden" name="section" value="contact" />
        <h2 className="h4">Contact details on the site</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {field("email", "Email", s.contact.email)}
          {field("phone", "Phone", s.contact.phone)}
          {field("whatsapp", "WhatsApp", s.contact.whatsapp)}
          {field("hours", "Opening hours", s.contact.hours, "e.g. Mon–Fri 8:00–17:00")}
        </div>
        {field("address", "Address shown on the contact page", s.contact.address)}
        <button className="btn" type="submit" disabled={!mayWrite}>
          Save contact details
        </button>
      </form>

      <form action={settingsAction} className="admin-card grid gap-4">
        <input type="hidden" name="section" value="company" />
        <h2 className="h4">Company</h2>
        <p className="prose-sm">Shown on the About page and needed for the imprint. Enter only confirmed registry data.</p>
        <div className="grid gap-4 md:grid-cols-2">
          {field("legalName", "Registered name", s.company.legalName)}
          {field("managingDirector", "Managing director", s.company.managingDirector)}
          {field("street", "Street", s.company.street)}
          {field("postcode", "Postcode", s.company.postcode)}
          {field("town", "Town", s.company.town)}
          {field("country", "Country", s.company.country)}
          {field("registerNumber", "Company register number", s.company.registerNumber)}
          {field("vatId", "VAT ID", s.company.vatId, undefined, true)}
        </div>
        <button className="btn" type="submit" disabled={!mayWrite}>
          Save company
        </button>
      </form>

      <form action={settingsAction} className="admin-card grid gap-4" id="pricing-wording">
        <input type="hidden" name="section" value="pricing" />
        <h2 className="h4">Pricing wording</h2>
        <p className="prose-sm">
          Shown beside advertised amounts: the price disclaimer on listing, quotation and ordering pages, and the delivery note. Leave a field empty to use the built-in wording in
          that language. Starting prices themselves are managed under{" "}
          <a className="link" href="/admin/pricing">
            Pricing
          </a>
          .
        </p>
        {(["disclaimer", "deliveryNote"] as const).map((name) => (
          <fieldset key={name} className="grid gap-3" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="label" style={{ padding: 0 }}>
              {name === "disclaimer" ? "Price disclaimer" : "Delivery note"}
            </legend>
            {(["en", "de", "cs", "sk"] as const).map((l) => (
              <div className="field" key={l}>
                <label htmlFor={`${name}_${l}`}>{l.toUpperCase()}</label>
                <textarea
                  id={`${name}_${l}`}
                  name={`${name}_${l}`}
                  className="input"
                  rows={2}
                  maxLength={name === "disclaimer" ? 600 : 300}
                  defaultValue={s.pricing[name][l]}
                  placeholder={defaultPricingTexts[l][name]}
                />
              </div>
            ))}
          </fieldset>
        ))}
        <button className="btn" type="submit" disabled={!mayWrite}>
          Save pricing wording
        </button>
      </form>
    </div>
  );
}
