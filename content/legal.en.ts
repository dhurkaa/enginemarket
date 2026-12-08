import { site } from "@/config/site";

export type LegalDoc = {
  title: string;
  description: string;
  updated: string;
  reviewed: boolean;
  sections: { h: string; p: string[]; list?: string[] }[];
};

const operator = site.legalName.published && site.legalName.value ? site.legalName.value : site.name;
const email = site.contact.email.value;
const imprintLines = [
  operator,
  [site.company.street, [site.company.postcode, site.company.town].filter(Boolean).join(" ")].filter(Boolean).join(", "),
  site.company.country,
  site.company.registerNumber && `Company register: ${site.company.registerNumber}`,
  site.company.vatId && `VAT ID: ${site.company.vatId}`,
  site.company.managingDirector && `Managing director: ${site.company.managingDirector}`,
].filter(Boolean) as string[];
const imprintComplete = Boolean(site.legalName.published && site.company.street && site.company.registerNumber);

export const legal: Record<"terms" | "privacy" | "imprint" | "cookies", LegalDoc> = {
  terms: {
    title: "Terms of sale",
    description: "How enquiries, quotations, fitment checks, payment and delivery work when you buy from EngineMarket.",
    updated: "2026-12-01",
    reviewed: false,
    sections: [
      {
        h: "1. Who sells",
        p: [`The seller is ${operator}${site.baseCountry.published ? `, based in ${site.baseCountry.value}` : ""}. Contact: ${email}.`],
      },
      {
        h: "2. Listings and enquiries",
        p: [
          "A listing on this website is an invitation to enquire, not a binding offer. Each listing marks which details have been verified, which come from the supplier and which are the manufacturer's reference figures for the engine code.",
          "Sending an enquiry, a quote request or a compatibility check costs nothing and does not oblige you to buy.",
        ],
      },
      {
        h: "3. Quotation and fitment",
        p: [
          "Before any order we confirm availability, price, condition and fitment in a written quotation. Where you give us your vehicle identification number (VIN), we check the engine code against it and tell you the result.",
          "A contract is made only when you accept our written quotation.",
        ],
      },
      {
        h: "4. Prices and payment",
        p: [
          "Prices are given on the quotation in euro, with the applicable VAT treatment stated on it. Payment terms are stated on the quotation and the invoice.",
          "Where a listing shows a price and can be ordered online, the price shown includes VAT. When you place an order, the engine is held for you for the period shown at checkout. If we must first confirm the fit for your vehicle or the delivery price, nothing is charged until we have confirmed both in writing; you then pay from your private order page by card or bank transfer.",
          "Card payments are processed on the payment provider’s own page; we never see or store your card details. A bank transfer must quote the order reference. The contract is concluded when we confirm the order and you have paid; if the hold expires before payment, the order lapses and nothing is owed.",
        ],
      },
      {
        h: "5. Delivery",
        p: [
          "Delivery cost and transit time are quoted for each order and destination. Please inspect the consignment on arrival and note any visible damage on the carrier's delivery note.",
        ],
      },
      {
        h: "6. Warranty and statutory rights",
        p: ["Any warranty offered for a specific item is stated in writing on its quotation. Your statutory rights as a consumer are not limited by these terms."],
      },
      {
        h: "7. Withdrawal for consumers",
        p: [
          "If you buy as a consumer at a distance, you may have a statutory right to withdraw from the contract within 14 days of delivery. The conditions and the return procedure are stated on your quotation.",
        ],
      },
    ],
  },
  privacy: {
    title: "Privacy policy",
    description: "What personal data EngineMarket collects through its forms, why, how long it is kept and your rights under the GDPR.",
    updated: "2026-11-20",
    reviewed: false,
    sections: [
      { h: "Who is responsible", p: [`The controller is ${operator}. Write to ${email} with any question about your data.`] },
      {
        h: "What we collect, and why",
        p: ["We collect only what you enter in a form, to answer it and, if you buy, to fulfil the contract (Art. 6(1)(b) GDPR):"],
        list: [
          "Quote requests and questions about a listing: name, email, phone, country, customer type, optional VIN, vehicle details and your message.",
          "Compatibility checks and engine sourcing requests: name, email, optional phone and country, VIN or vehicle details, engine code and your message.",
          "Trade account applications: company, optional VAT ID, business type, name, email, phone, country and expected volume.",
          "Delivery quote requests and contact messages: name, email, optional phone, destination and your message.",
        ],
      },
      {
        h: "Reviews",
        p: [
          "If you review an order, we publish your rating, your text, the name you chose to show, your delivery country, the engine bought and the month of delivery, with your consent (Art. 6(1)(a) GDPR). Your full name, email and address are never shown. You can take the review down at any time from your order page, which withdraws your consent; we keep the text and the decision on it as a record, unpublished.",
        ],
      },
      {
        h: "Technical data",
        p: [
          "To stop automated spam we store a one-way hash of your IP address and your browser's user-agent with each request. The hash cannot be turned back into your IP address.",
        ],
      },
      {
        h: "How long we keep it",
        p: [
          "Enquiries that do not lead to a sale are deleted after a retention period to be set by the business. Invoices and the data on them are kept as long as accounting law requires.",
        ],
      },
      {
        h: "Who else sees it",
        p: [
          "Our hosting, database and email providers process data on our behalf under data processing agreements. A carrier receives the delivery details it needs. We do not sell data or use it for advertising.",
        ],
      },
      {
        h: "Your rights",
        p: [
          "You may ask for a copy of your data, its correction or deletion, a restriction, or object to its use, and take it elsewhere. You may also complain to your national data protection authority.",
        ],
      },
      { h: "Cookies", p: ["This website sets no tracking or advertising cookies. See the cookie notice."] },
    ],
  },
  imprint: {
    title: "Imprint",
    description: "Company details of the operator of enginemarket.eu.",
    updated: "2026-11-20",
    reviewed: imprintComplete,
    sections: [
      {
        h: "Operator",
        p: imprintComplete ? imprintLines : [...imprintLines, "The full registered company details are being added."],
      },
      { h: "Contact", p: [`Email ${email}${site.contact.phone.published ? ` · Phone ${site.contact.phone.value}` : ""}`] },
      {
        h: "Trademarks",
        p: [
          "Vehicle and engine manufacturer names are trademarks of their owners and are used only to describe what a part is and which vehicles it may fit. EngineMarket is not affiliated with any manufacturer.",
        ],
      },
    ],
  },
  cookies: {
    title: "Cookies",
    description: "EngineMarket uses no tracking or advertising cookies. What the website stores in your browser, and why.",
    updated: "2026-12-08",
    reviewed: false,
    sections: [
      {
        h: "What we use",
        p: [
          "This website sets no cookies for tracking, analytics or advertising, so it asks for no consent. Fonts are served from this website itself.",
          "Staff who sign in to the administration area receive one strictly necessary session cookie (em_admin, HttpOnly). It ends after 8 hours without use and at the latest 3 days after sign-in.",
          "When you put an engine in the cart, the cookie em_cart remembers which listings are in it: only their reference numbers, nothing about you. It lasts 30 days and is removed when you place the order or empty the cart. It is strictly necessary for the cart to work, so it needs no consent.",
          "When you save an engine, add one to a comparison or open a listing, your browser keeps three short lists in its local storage (em.saved, em.compare, em.recent): listing reference numbers and names only, nothing about you. They exist so that the Saved, Compare and Recently viewed features work, stay on your device, and are removed when you clear them or your browser data. Only the reference numbers are sent back to us, to show what those listings look like now.",
          "Card payments happen on the payment provider’s own page, under that provider’s cookie policy.",
        ],
      },
      { h: "If this changes", p: ["If analytics are added, we will ask for your consent first, with a clear choice to refuse, and list each cookie here."] },
    ],
  },
};
