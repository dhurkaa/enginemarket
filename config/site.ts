/**
 * Site-wide business facts. Every fact carries `published`: a value is shown on the site only when the
 * business has confirmed it (see LAUNCH_CHECKLIST.md). Components read from here; never hard-code a fact
 * in a component. Thresholds and switches that change behaviour live in `features`.
 */

type Fact<T> = { value: T; published: boolean; note?: string };

const env = (k: string) => (process.env[k] ?? "").trim();

export const site = {
  name: "EngineMarket",
  legalName: { value: "", published: false, note: "Registered company name: required for the imprint." } as Fact<string>,
  domain: "enginemarket.eu",
  /** Canonical origin for links, sitemap, Open Graph and JSON-LD. Override with NEXT_PUBLIC_SITE_URL. */
  url: (process.env.NEXT_PUBLIC_SITE_URL ?? "https://enginemarket.eu").replace(/\/$/, ""),
  currency: "EUR",
  defaultCountry: "SK",
  baseCountry: { value: "Slovakia", published: true, note: "From the original brief: stock ships from Slovakia." } as Fact<string>,

  contact: {
    /** The sales inbox. Shown publicly because every form also lands in the admin, so nothing is lost. */
    email: { value: env("NEXT_PUBLIC_CONTACT_EMAIL") || "sales@enginemarket.eu", published: true, note: "Confirm the mailbox exists before launch." } as Fact<string>,
    /** A phone number is shown only once NEXT_PUBLIC_CONTACT_PHONE is set: the brief's number was a placeholder. */
    phone: { value: env("NEXT_PUBLIC_CONTACT_PHONE"), published: env("NEXT_PUBLIC_CONTACT_PHONE") !== "" } as Fact<string>,
    whatsapp: { value: env("NEXT_PUBLIC_CONTACT_WHATSAPP"), published: env("NEXT_PUBLIC_CONTACT_WHATSAPP") !== "" } as Fact<string>,
    timeZone: "Europe/Bratislava",
    /** Opening hours are not shown until confirmed. */
    hours: {
      value: [] as { label: string; value: string }[],
      published: false,
      note: "The brief's hours (Mon–Fri 8–17, Sat 9–12) were placeholders.",
    },
  },

  /** Imprint details. Empty values are omitted from the page; the imprint shows a pending notice until filled. */
  company: {
    street: "",
    town: "",
    postcode: "",
    country: "Slovakia",
    registerNumber: "",
    vatId: "",
    managingDirector: "",
  },

  features: {
    /**
     * Binding 48-hour holds. Off by default: a hold is only offered when this is "true" AND the listing is
     * marked reservable, is available and has a verified price (lib/inventory/rules.ts).
     */
    reservations: env("RESERVATIONS_ENABLED") === "true",
    reservationHours: 48,
    /** Show grades on listings and the grades page as policy. Off until the grading criteria are confirmed. */
    gradesConfirmed: env("GRADES_CONFIRMED") === "true",
  },

  /** Lead protection (lib/leads/guard.ts). */
  leads: {
    /** A form submitted faster than this after the page rendered is treated as automated. */
    minFillMs: 2500,
    /** Per IP-hash: at most this many submissions in the window. */
    rateLimit: { max: 6, windowMinutes: 10 },
    /** The same email, kind and engine inside this window returns the existing reference. */
    duplicateWindowMinutes: 15,
  },

  /** Countries the business sells to: used in forms. No delivery prices are attached (none are confirmed). */
  countries: [
    "SK", "CZ", "AT", "HU", "PL", "SI", "DE", "HR", "NL", "BE", "LU", "IT", "FR", "DK", "ES", "PT",
    "SE", "FI", "IE", "RO", "BG", "GR", "EE", "LV", "LT", "CY", "MT",
  ] as const,
} as const;

export type CountryCode = (typeof site.countries)[number];

/** Grades describe condition. Months of warranty are deliberately absent until confirmed. */
export const GRADES = ["R", "A", "B", "C"] as const;
export type Grade = (typeof GRADES)[number];

export const isShown = <T,>(f: Fact<T>) => f.published && Boolean(f.value) && (!Array.isArray(f.value) || f.value.length > 0);
