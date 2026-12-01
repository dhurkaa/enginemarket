/**
 * Form schemas, shared by the browser (inline errors) and the API (the real check). Every message is a key
 * under "errors" in messages/<locale>.json.
 */
import { z } from "zod";
import { site } from "@/config/site";

const text = (max: number, key: string) => z.string().trim().max(max, key);
const name = z.string().trim().min(2, "name").max(120, "name");
const email = z.string().trim().max(200, "email").email("email");
const phone = z
  .string()
  .trim()
  .max(40, "phone")
  .refine((v) => (v.match(/\d/g) ?? []).length >= 6 && /^[+\d\s()./-]+$/.test(v), "phone");
const optionalPhone = z.union([z.literal(""), phone]).optional().default("");
const country = z.enum(site.countries, { message: "country" });
const optionalCountry = z.union([z.literal(""), country]).optional().default("");
/** VIN: 17 characters, no I, O or Q. */
export const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/;
const vinOptional = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase().replace(/\s+/g, ""))
  .refine((v) => v === "" || VIN_RE.test(v), "vin")
  .optional()
  .default("");
const engineId = z.string().regex(/^em-\d{4,}$/, "engine");
const consent = z.union([z.literal(true), z.literal("true"), z.literal("on")], { message: "consent" }).transform(() => true as const);
const message = text(4000, "message").optional().default("");

/** Anti-abuse fields every form carries: a field people never see, and when the form was shown. */
const guard = {
  website: z.string().max(0, "trap").optional().default(""),
  startedAt: z.coerce.number().int().nonnegative().optional().default(0),
};

export const LEAD_KINDS = ["quote", "question", "compatibility", "sourcing", "trade", "contact", "delivery"] as const;
export type LeadKind = (typeof LEAD_KINDS)[number] | "reservation";
export const CUSTOMER_TYPES = ["private", "business"] as const;

export const quoteSchema = z.object({
  kind: z.literal("quote"),
  engineId,
  name,
  email,
  phone,
  country,
  customerType: z.enum(CUSTOMER_TYPES, { message: "customerType" }),
  company: text(160, "company").optional().default(""),
  vin: vinOptional,
  vehicle: text(200, "vehicle").optional().default(""),
  message,
  reserve: z.union([z.boolean(), z.literal("true"), z.literal("false"), z.literal("")]).optional().transform((v) => v === true || v === "true"),
  consent,
  ...guard,
});

export const questionSchema = z.object({
  kind: z.literal("question"),
  engineId,
  name,
  email,
  phone: optionalPhone,
  message: z.string().trim().min(5, "message").max(4000, "message"),
  consent,
  ...guard,
});

export const compatibilitySchema = z
  .object({
    kind: z.literal("compatibility"),
    engineId: z.union([z.literal(""), engineId]).optional().default(""),
    name,
    email,
    phone: optionalPhone,
    country: optionalCountry,
    vin: vinOptional,
    make: text(60, "vehicle").optional().default(""),
    model: text(80, "vehicle").optional().default(""),
    year: z
      .string()
      .trim()
      .refine((v) => v === "" || (/^\d{4}$/.test(v) && Number(v) >= 1980 && Number(v) <= new Date().getFullYear() + 1), "year")
      .optional()
      .default(""),
    engineCode: text(40, "engineCode").optional().default(""),
    message,
    consent,
    ...guard,
  })
  .refine((v) => v.vin !== "" || (v.make !== "" && v.model !== ""), { message: "vinOrVehicle", path: ["vin"] });

export const sourcingSchema = z
  .object({
    kind: z.literal("sourcing"),
    name,
    email,
    phone: optionalPhone,
    country: optionalCountry,
    customerType: z.enum(CUSTOMER_TYPES, { message: "customerType" }).optional().default("private"),
    engineCode: text(40, "engineCode").optional().default(""),
    vin: vinOptional,
    vehicle: text(200, "vehicle").optional().default(""),
    partType: z.enum(["complete_engine", "long_block", "short_block", "cylinder_head", "crankshaft", "components", "unsure"]).optional().default("unsure"),
    message,
    consent,
    ...guard,
  })
  .refine((v) => v.engineCode !== "" || v.vin !== "" || v.vehicle.length >= 3, { message: "sourcingNeed", path: ["engineCode"] });

export const tradeSchema = z.object({
  kind: z.literal("trade"),
  company: z.string().trim().min(2, "company").max(160, "company"),
  vatId: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase().replace(/\s+/g, ""))
    .refine((v) => v === "" || /^[A-Z]{2}[A-Z0-9]{2,13}$/.test(v), "vatId")
    .optional()
    .default(""),
  businessType: z.enum(["workshop", "dealer", "reseller", "fleet", "other"], { message: "businessType" }),
  name,
  email,
  phone,
  country,
  volume: z.enum(["1-5", "6-20", "21-50", "50+"], { message: "volume" }),
  message,
  consent,
  ...guard,
});

/**
 * What a contact enquiry is about. The first seven are the request types on the contact form; the rest
 * are kept so older leads still read correctly.
 */
export const CONTACT_TOPICS = ["quote", "sourcing", "fitment", "trade", "delivery", "condition", "general", "order", "press", "other"] as const;
export const FORM_TOPICS = CONTACT_TOPICS.slice(0, 7) as readonly ContactTopic[];
export type ContactTopic = (typeof CONTACT_TOPICS)[number];

export const contactSchema = z.object({
  kind: z.literal("contact"),
  /** The listing the enquiry started from (its "Request a quote" or "Check compatibility" button). */
  engineId: z.union([z.literal(""), engineId]).optional().default(""),
  name,
  email,
  phone: optionalPhone,
  topic: z.enum(CONTACT_TOPICS).optional().default("general"),
  engineCode: text(40, "engineCode").optional().default(""),
  vehicle: text(200, "vehicle").optional().default(""),
  message: z.string().trim().min(5, "message").max(4000, "message"),
  consent,
  ...guard,
});

export const deliverySchema = z.object({
  kind: z.literal("delivery"),
  engineId: z.union([z.literal(""), engineId]).optional().default(""),
  name,
  email,
  phone: optionalPhone,
  country,
  destination: z.string().trim().min(2, "destination").max(120, "destination"),
  tailLift: z.enum(["yes", "no", "unsure"]).optional().default("unsure"),
  message,
  consent,
  ...guard,
});

export const leadSchemas = {
  quote: quoteSchema,
  question: questionSchema,
  compatibility: compatibilitySchema,
  sourcing: sourcingSchema,
  trade: tradeSchema,
  contact: contactSchema,
  delivery: deliverySchema,
} as const;

export type LeadInput =
  | z.output<typeof quoteSchema>
  | z.output<typeof questionSchema>
  | z.output<typeof compatibilitySchema>
  | z.output<typeof sourcingSchema>
  | z.output<typeof tradeSchema>
  | z.output<typeof contactSchema>
  | z.output<typeof deliverySchema>;

export type FieldErrors = Record<string, string>;

/** Turn a zod error into { field: messageKey }, first message per field. */
export function fieldErrors(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

/** Checkout: buyer, delivery address and payment method. Amounts are never part of it. */
export const checkoutSchema = z
  .object({
    customerType: z.enum(CUSTOMER_TYPES, { message: "customerType" }),
    name,
    email,
    phone,
    company: text(160, "company").optional().default(""),
    vatId: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase().replace(/\s+/g, ""))
      .refine((v) => v === "" || /^[A-Z]{2}[A-Z0-9]{2,13}$/.test(v), "vatId")
      .optional()
      .default(""),
    shipName: text(120, "name").optional().default(""),
    street: z.string().trim().min(3, "street").max(200, "street"),
    postcode: z.string().trim().min(3, "postcode").max(12, "postcode"),
    town: z.string().trim().min(2, "town").max(100, "town"),
    country,
    vin: vinOptional,
    vehicle: text(200, "vehicle").optional().default(""),
    notes: text(2000, "message").optional().default(""),
    paymentMethod: z.enum(["card", "bank_transfer"], { message: "paymentMethod" }),
    terms: z.union([z.literal(true), z.literal("true"), z.literal("on")], { message: "terms" }).transform(() => true as const),
    website: z.string().max(0, "trap").optional().default(""),
    startedAt: z.coerce.number().int().nonnegative().optional().default(0),
  })
  .refine((v) => v.customerType === "private" || v.company.length >= 2, { message: "company", path: ["company"] });
export type CheckoutForm = z.output<typeof checkoutSchema>;
