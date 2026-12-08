type Fact<T> = { value: T; published: boolean; note?: string };

const env = (k: string) => (process.env[k] ?? "").trim();

export const site = {
  name: "EngineMarket",
  legalName: { value: "", published: false, note: "Registered company name: required for the imprint." } as Fact<string>,
  domain: "enginemarket.eu",
  url: (process.env.NEXT_PUBLIC_SITE_URL ?? "https://enginemarket.eu").replace(/\/$/, ""),
  currency: "EUR",
  defaultCountry: "SK",
  baseCountry: { value: "Slovakia", published: true, note: "From the original brief: stock ships from Slovakia." } as Fact<string>,

  contact: {
    email: { value: env("NEXT_PUBLIC_CONTACT_EMAIL") || "sales@enginemarket.eu", published: true, note: "Confirm the mailbox exists before launch." } as Fact<string>,
    phone: { value: env("NEXT_PUBLIC_CONTACT_PHONE"), published: env("NEXT_PUBLIC_CONTACT_PHONE") !== "" } as Fact<string>,
    whatsapp: { value: env("NEXT_PUBLIC_CONTACT_WHATSAPP"), published: env("NEXT_PUBLIC_CONTACT_WHATSAPP") !== "" } as Fact<string>,
    timeZone: "Europe/Bratislava",
    hours: {
      value: [] as { label: string; value: string }[],
      published: false,
      note: "The brief's hours (Mon–Fri 8–17, Sat 9–12) were placeholders.",
    },
  },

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
    reservations: env("RESERVATIONS_ENABLED") === "true",
    reservationHours: 48,
    gradesConfirmed: env("GRADES_CONFIRMED") === "true",
  },

  leads: {
    minFillMs: 2500,
    rateLimit: { max: 6, windowMinutes: 10 },
    duplicateWindowMinutes: 15,
  },

  countries: [
    "SK",
    "CZ",
    "AT",
    "HU",
    "PL",
    "SI",
    "DE",
    "HR",
    "NL",
    "BE",
    "LU",
    "IT",
    "FR",
    "DK",
    "ES",
    "PT",
    "SE",
    "FI",
    "IE",
    "RO",
    "BG",
    "GR",
    "EE",
    "LV",
    "LT",
    "CY",
    "MT",
  ] as const,
} as const;

export type CountryCode = (typeof site.countries)[number];

export const GRADES = ["R", "A", "B", "C"] as const;
export type Grade = (typeof GRADES)[number];

export const isShown = <T>(f: Fact<T>) => f.published && Boolean(f.value) && (!Array.isArray(f.value) || f.value.length > 0);
