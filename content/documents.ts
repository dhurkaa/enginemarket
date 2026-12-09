import type { Locale } from "@/i18n/config";

/**
 * The words on order documents (order confirmation, invoice), in each language of the site. A document is
 * written in the language its order was placed in.
 *
 * One typed object per language, as for mails (content/mails.ts): a missing text is a compile error.
 * The Slovak, Czech and German texts were written by the developer. They, and the invoice layout as a
 * whole, need a read by the business's accountant before the first real invoice is issued.
 */
export interface DocumentTexts {
  confirmation: string;
  invoice: string;
  seller: string;
  buyer: string;
  deliverTo: string;
  orderNo: string;
  orderDate: string;
  invoiceNo: string;
  issueDate: string;
  /** For a prepaid order this is the date the invoice has to state besides its date of issue. */
  paymentDate: string;
  paymentMethod: string;
  methods: { card: string; bank_transfer: string };
  regNo: string;
  vatId: string;
  vehicle: string;
  vin: string;
  item: string;
  qty: string;
  unitNet: string;
  vatRate: string;
  vat: string;
  gross: string;
  delivery: (country: string) => string;
  /** `rate` is "23 %". */
  netAt: (rate: string) => string;
  vatAt: (rate: string) => string;
  total: string;
  toBeConfirmed: string;
  /** On a confirmation whose delivery price is not yet confirmed. */
  totalOpen: string;
  paidOn: (date: string) => string;
  notPaidYet: string;
  payBy: string;
  bank: { holder: string; iban: string; bic: string; bank: string; amount: string; reference: string };
  notTaxDocument: string;
  page: (n: number, of: number) => string;
}

const en: DocumentTexts = {
  confirmation: "Order confirmation",
  invoice: "Invoice",
  seller: "Seller",
  buyer: "Buyer",
  deliverTo: "Deliver to",
  orderNo: "Order number",
  orderDate: "Order date",
  invoiceNo: "Invoice number",
  issueDate: "Date of issue",
  paymentDate: "Payment received",
  paymentMethod: "Payment method",
  methods: { card: "Card", bank_transfer: "Bank transfer" },
  regNo: "Company reg. no.",
  vatId: "VAT ID",
  vehicle: "Vehicle",
  vin: "VIN",
  item: "Item",
  qty: "Qty",
  unitNet: "Unit price excl. VAT",
  vatRate: "VAT rate",
  vat: "VAT",
  gross: "Total incl. VAT",
  delivery: (country) => `Delivery to ${country}`,
  netAt: (rate) => `Net at ${rate}`,
  vatAt: (rate) => `VAT ${rate}`,
  total: "Total incl. VAT",
  toBeConfirmed: "to be confirmed",
  totalOpen: "The total is final once the delivery price is confirmed.",
  paidOn: (date) => `Paid in full on ${date}. Nothing further is due.`,
  notPaidYet: "Not yet paid.",
  payBy: "Please pay by bank transfer, quoting the reference exactly:",
  bank: { holder: "Account holder", iban: "IBAN", bic: "BIC", bank: "Bank", amount: "Amount", reference: "Reference" },
  notTaxDocument: "This confirmation is not a tax document. An invoice is issued once the order is paid.",
  page: (n, of) => `Page ${n} of ${of}`,
};

const sk: DocumentTexts = {
  confirmation: "Potvrdenie objednávky",
  invoice: "Faktúra",
  seller: "Dodávateľ",
  buyer: "Odberateľ",
  deliverTo: "Dodacia adresa",
  orderNo: "Číslo objednávky",
  orderDate: "Dátum objednávky",
  invoiceNo: "Číslo faktúry",
  issueDate: "Dátum vyhotovenia",
  paymentDate: "Dátum prijatia platby",
  paymentMethod: "Spôsob úhrady",
  methods: { card: "Platobná karta", bank_transfer: "Bankový prevod" },
  regNo: "IČO",
  vatId: "IČ DPH",
  vehicle: "Vozidlo",
  vin: "VIN",
  item: "Položka",
  qty: "Počet",
  unitNet: "Cena bez DPH",
  vatRate: "Sadzba DPH",
  vat: "DPH",
  gross: "Spolu s DPH",
  delivery: (country) => `Doprava: ${country}`,
  netAt: (rate) => `Základ dane ${rate}`,
  vatAt: (rate) => `DPH ${rate}`,
  total: "Spolu s DPH",
  toBeConfirmed: "bude potvrdené",
  totalOpen: "Celková suma je konečná po potvrdení ceny dopravy.",
  paidOn: (date) => `Uhradené v plnej výške dňa ${date}. Neplaťte.`,
  notPaidYet: "Zatiaľ neuhradené.",
  payBy: "Zaplaťte, prosím, bankovým prevodom a uveďte presne tento variabilný symbol alebo referenciu:",
  bank: { holder: "Majiteľ účtu", iban: "IBAN", bic: "BIC", bank: "Banka", amount: "Suma", reference: "Referencia" },
  notTaxDocument: "Toto potvrdenie nie je daňovým dokladom. Faktúru vystavíme po úhrade objednávky.",
  page: (n, of) => `Strana ${n} z ${of}`,
};

const cs: DocumentTexts = {
  confirmation: "Potvrzení objednávky",
  invoice: "Faktura",
  seller: "Dodavatel",
  buyer: "Odběratel",
  deliverTo: "Dodací adresa",
  orderNo: "Číslo objednávky",
  orderDate: "Datum objednávky",
  invoiceNo: "Číslo faktury",
  issueDate: "Datum vystavení",
  paymentDate: "Datum přijetí platby",
  paymentMethod: "Způsob úhrady",
  methods: { card: "Platební karta", bank_transfer: "Bankovní převod" },
  regNo: "IČO",
  vatId: "DIČ",
  vehicle: "Vozidlo",
  vin: "VIN",
  item: "Položka",
  qty: "Počet",
  unitNet: "Cena bez DPH",
  vatRate: "Sazba DPH",
  vat: "DPH",
  gross: "Celkem s DPH",
  delivery: (country) => `Doprava: ${country}`,
  netAt: (rate) => `Základ daně ${rate}`,
  vatAt: (rate) => `DPH ${rate}`,
  total: "Celkem s DPH",
  toBeConfirmed: "bude potvrzeno",
  totalOpen: "Celková částka je konečná po potvrzení ceny dopravy.",
  paidOn: (date) => `Uhrazeno v plné výši dne ${date}. Neplaťte.`,
  notPaidYet: "Zatím neuhrazeno.",
  payBy: "Zaplaťte, prosím, bankovním převodem a uveďte přesně tuto referenci:",
  bank: { holder: "Majitel účtu", iban: "IBAN", bic: "BIC", bank: "Banka", amount: "Částka", reference: "Reference" },
  notTaxDocument: "Toto potvrzení není daňovým dokladem. Fakturu vystavíme po úhradě objednávky.",
  page: (n, of) => `Strana ${n} z ${of}`,
};

const de: DocumentTexts = {
  confirmation: "Auftragsbestätigung",
  invoice: "Rechnung",
  seller: "Verkäufer",
  buyer: "Käufer",
  deliverTo: "Lieferadresse",
  orderNo: "Bestellnummer",
  orderDate: "Bestelldatum",
  invoiceNo: "Rechnungsnummer",
  issueDate: "Rechnungsdatum",
  paymentDate: "Zahlungseingang",
  paymentMethod: "Zahlungsart",
  methods: { card: "Karte", bank_transfer: "Banküberweisung" },
  regNo: "Handelsregister-Nr.",
  vatId: "USt-IdNr.",
  vehicle: "Fahrzeug",
  vin: "FIN",
  item: "Position",
  qty: "Menge",
  unitNet: "Einzelpreis netto",
  vatRate: "USt.-Satz",
  vat: "USt.",
  gross: "Gesamt brutto",
  delivery: (country) => `Lieferung: ${country}`,
  netAt: (rate) => `Netto ${rate}`,
  vatAt: (rate) => `USt. ${rate}`,
  total: "Gesamtbetrag brutto",
  toBeConfirmed: "wird bestätigt",
  totalOpen: "Der Gesamtbetrag steht fest, sobald der Lieferpreis bestätigt ist.",
  paidOn: (date) => `Vollständig bezahlt am ${date}. Es ist nichts mehr zu zahlen.`,
  notPaidYet: "Noch nicht bezahlt.",
  payBy: "Bitte zahlen Sie per Banküberweisung und geben Sie genau diesen Verwendungszweck an:",
  bank: { holder: "Kontoinhaber", iban: "IBAN", bic: "BIC", bank: "Bank", amount: "Betrag", reference: "Verwendungszweck" },
  notTaxDocument: "Diese Bestätigung ist keine Rechnung. Die Rechnung stellen wir aus, sobald die Bestellung bezahlt ist.",
  page: (n, of) => `Seite ${n} von ${of}`,
};

export const documentTexts: Record<Locale, DocumentTexts> = { en, sk, cs, de };
