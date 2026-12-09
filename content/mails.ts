import type { Locale } from "@/i18n/config";

/**
 * What mails to customers say, in each language of the site. A customer is written to in the language they
 * used when they sent the enquiry or placed the order. Mails to the team are English (lib/orders/mails.ts,
 * lib/leads/service.ts).
 *
 * One typed object per language: a missing or misspelt text is a compile error, not a blank line in a mail.
 * The Slovak, Czech and German texts were written by the developer, not by a native speaker: have them read
 * before launch.
 */

type LeadKind = "quote" | "question" | "compatibility" | "sourcing" | "trade" | "contact" | "delivery" | "reservation";
type LeadTopic = "quote" | "sourcing" | "fitment" | "trade" | "delivery" | "condition";

export interface MailTexts {
  hello: (name: string) => string;

  // Enquiries
  leadKinds: Record<LeadKind, string>;
  leadTopics: Record<LeadTopic, string>;
  leadSubject: (label: string, ref: string) => string;
  /** `engine` is "BMW B58B30B" or null. */
  leadThanks: (label: string, engine: string | null, ref: string) => string;
  leadHold: (until: string, holdRef: string) => string;
  leadNext: string;

  // Orders
  toBeConfirmed: string;
  deliveryTo: (country: string) => string;
  totalInclVat: string;
  bank: { holder: string; iban: string; bic: string; bank: string; amount: string; reference: string };
  payCard: string;
  payTransfer: string;
  orderPage: string;
  placed: { subject: (ref: string) => string; thanks: (name: string, ref: string, until: string | null) => string; pending: string };
  confirmed: { subject: (ref: string) => string; line: (ref: string) => string };
  paid: { subject: (ref: string) => string; line: (amount: string, ref: string) => string };
  shipped: { subject: (ref: string) => string; line: (ref: string, carrier: string | null) => string; trackingNumber: string; tracking: string; inspect: string };
  delivered: { subject: (ref: string) => string; line: (ref: string, shop: string) => string; problem: string; review: string };
  cancelled: { subject: (ref: string) => string; line: (ref: string) => string };
  expired: { subject: (ref: string) => string; line: (ref: string) => string };
  refunded: { subject: (ref: string) => string; line: (amount: string, ref: string) => string };
}

const en: MailTexts = {
  hello: (name) => `Hello ${name},`,
  leadKinds: {
    quote: "Quote request",
    question: "Question",
    compatibility: "Compatibility check",
    sourcing: "Engine sourcing request",
    trade: "Trade account application",
    contact: "Contact message",
    delivery: "Delivery quote request",
    reservation: "Reservation",
  },
  leadTopics: {
    quote: "Quote request",
    sourcing: "Engine sourcing request",
    fitment: "Fitment check",
    trade: "Trade account enquiry",
    delivery: "Delivery enquiry",
    condition: "Condition enquiry",
  },
  leadSubject: (label, ref) => `we received your ${label.toLowerCase()} (${ref})`,
  leadThanks: (label, engine, ref) => `Thank you. We have your ${label.toLowerCase()}${engine ? ` for ${engine}` : ""}. Your reference is ${ref}.`,
  leadHold: (until, holdRef) => `The listing is held for you until ${until} (hold ${holdRef}).`,
  leadNext: "A member of our team will reply by email. Availability, price and fitment are confirmed in writing before anything is ordered.",
  toBeConfirmed: "to be confirmed",
  deliveryTo: (country) => `Delivery to ${country}`,
  totalInclVat: "Total incl. VAT",
  bank: { holder: "Account holder", iban: "IBAN", bic: "BIC", bank: "Bank", amount: "Amount", reference: "Reference" },
  payCard: "Pay securely by card from your order page:",
  payTransfer: "Please pay by bank transfer, quoting the reference exactly:",
  orderPage: "Your order page:",
  placed: {
    subject: (ref) => `Your order ${ref}`,
    thanks: (name, ref, until) => `Thank you, ${name}. We have your order ${ref} and the engine is held for you${until ? ` until ${until}` : ""}.`,
    pending: "Before anything is charged we confirm the fit for your vehicle and the delivery price. You will hear from us by email; nothing is due until then.",
  },
  confirmed: { subject: (ref) => `Order ${ref} confirmed: ready for payment`, line: (ref) => `We have confirmed your order ${ref}.` },
  paid: {
    subject: (ref) => `Payment received for ${ref}`,
    line: (amount, ref) => `We have received ${amount} for order ${ref}. We now prepare it for dispatch and write again with tracking.`,
  },
  shipped: {
    subject: (ref) => `Order ${ref} is on its way`,
    line: (ref, carrier) => `Your order ${ref} has been handed to ${carrier ?? "the carrier"}.`,
    trackingNumber: "Tracking number",
    tracking: "Tracking",
    inspect: "Please inspect the package on delivery and note any damage on the delivery note before you sign.",
  },
  delivered: {
    subject: (ref) => `Order ${ref} delivered: how did it go?`,
    line: (ref, shop) => `Our records show order ${ref} as delivered. Thank you for buying from ${shop}.`,
    problem: "If anything is not right with the engine or the delivery, reply to this mail and we will sort it out.",
    review:
      "If you have a minute, tell other buyers how it went. Reviews can only be written from this private link, so every review on our site comes from a real, delivered order. We publish good and bad ones alike:",
  },
  cancelled: { subject: (ref) => `Order ${ref} cancelled`, line: (ref) => `Order ${ref} has been cancelled and nothing will be charged.` },
  expired: {
    subject: (ref) => `Order ${ref} has expired`,
    line: (ref) => `The hold on order ${ref} has run out before payment, so the engine has been released. Reply to this mail if you still want it.`,
  },
  refunded: { subject: (ref) => `Refund for ${ref}`, line: (amount, ref) => `We have refunded ${amount} for order ${ref}. Card refunds usually show within 5–10 working days.` },
};

const sk: MailTexts = {
  hello: (name) => `Dobrý deň, ${name},`,
  leadKinds: {
    quote: "Žiadosť o cenovú ponuku",
    question: "Otázka",
    compatibility: "Overenie kompatibility",
    sourcing: "Žiadosť o zabezpečenie motora",
    trade: "Žiadosť o obchodný účet",
    contact: "Správa",
    delivery: "Žiadosť o cenu dopravy",
    reservation: "Rezervácia",
  },
  leadTopics: {
    quote: "Žiadosť o cenovú ponuku",
    sourcing: "Žiadosť o zabezpečenie motora",
    fitment: "Overenie vhodnosti",
    trade: "Otázka k obchodnému účtu",
    delivery: "Otázka k doprave",
    condition: "Otázka k stavu",
  },
  leadSubject: (label, ref) => `prijali sme vašu požiadavku: ${label} (${ref})`,
  leadThanks: (label, engine, ref) => `Ďakujeme. Vašu požiadavku sme prijali (${label}${engine ? `, ${engine}` : ""}). Vaše referenčné číslo je ${ref}.`,
  leadHold: (until, holdRef) => `Ponuka je pre vás rezervovaná do ${until} (rezervácia ${holdRef}).`,
  leadNext: "Odpovie vám člen nášho tímu e-mailom. Dostupnosť, cenu a vhodnosť potvrdzujeme písomne predtým, než sa čokoľvek objedná.",
  toBeConfirmed: "bude potvrdené",
  deliveryTo: (country) => `Doprava – ${country}`,
  totalInclVat: "Spolu s DPH",
  bank: { holder: "Majiteľ účtu", iban: "IBAN", bic: "BIC", bank: "Banka", amount: "Suma", reference: "Referencia platby" },
  payCard: "Zaplaťte bezpečne kartou na stránke objednávky:",
  payTransfer: "Zaplaťte, prosím, bankovým prevodom a uveďte presne túto referenciu:",
  orderPage: "Stránka vašej objednávky:",
  placed: {
    subject: (ref) => `Vaša objednávka ${ref}`,
    thanks: (name, ref, until) => `Ďakujeme, ${name}. Vašu objednávku ${ref} sme prijali a motor je pre vás rezervovaný${until ? ` do ${until}` : ""}.`,
    pending: "Predtým, než čokoľvek zaplatíte, potvrdíme vhodnosť pre vaše vozidlo a cenu dopravy. Ozveme sa vám e-mailom; dovtedy nie je nič splatné.",
  },
  confirmed: { subject: (ref) => `Objednávka ${ref} potvrdená: pripravená na platbu`, line: (ref) => `Vašu objednávku ${ref} sme potvrdili.` },
  paid: {
    subject: (ref) => `Platba za objednávku ${ref} prijatá`,
    line: (amount, ref) => `Prijali sme ${amount} za objednávku ${ref}. Teraz ju pripravujeme na odoslanie a ozveme sa so sledovacím číslom.`,
  },
  shipped: {
    subject: (ref) => `Objednávka ${ref} je na ceste`,
    line: (ref, carrier) => `Vaša objednávka ${ref} bola odovzdaná dopravcovi${carrier ? ` ${carrier}` : ""}.`,
    trackingNumber: "Sledovacie číslo",
    tracking: "Sledovanie zásielky",
    inspect: "Pri doručení zásielku, prosím, skontrolujte a prípadné poškodenie zapíšte do dodacieho listu ešte pred podpisom.",
  },
  delivered: {
    subject: (ref) => `Objednávka ${ref} doručená: ako to dopadlo?`,
    line: (ref, shop) => `Podľa našich záznamov bola objednávka ${ref} doručená. Ďakujeme, že ste nakúpili v ${shop}.`,
    problem: "Ak niečo s motorom alebo doručením nie je v poriadku, odpovedzte na tento e-mail a vyriešime to.",
    review:
      "Ak máte chvíľu, napíšte ostatným kupujúcim, ako to prebehlo. Recenziu možno napísať len z tohto súkromného odkazu, takže každá recenzia na našej stránke pochádza zo skutočnej doručenej objednávky. Zverejňujeme dobré aj zlé:",
  },
  cancelled: { subject: (ref) => `Objednávka ${ref} zrušená`, line: (ref) => `Objednávka ${ref} bola zrušená a nič vám nebude účtované.` },
  expired: {
    subject: (ref) => `Platnosť objednávky ${ref} vypršala`,
    line: (ref) => `Rezervácia objednávky ${ref} vypršala pred zaplatením, preto bol motor uvoľnený. Ak oň stále máte záujem, odpovedzte na tento e-mail.`,
  },
  refunded: {
    subject: (ref) => `Vrátenie platby za objednávku ${ref}`,
    line: (amount, ref) => `Vrátili sme ${amount} za objednávku ${ref}. Vrátenie na kartu sa zvyčajne prejaví do 5–10 pracovných dní.`,
  },
};

const cs: MailTexts = {
  hello: (name) => `Dobrý den, ${name},`,
  leadKinds: {
    quote: "Žádost o cenovou nabídku",
    question: "Dotaz",
    compatibility: "Ověření kompatibility",
    sourcing: "Žádost o zajištění motoru",
    trade: "Žádost o obchodní účet",
    contact: "Zpráva",
    delivery: "Žádost o cenu dopravy",
    reservation: "Rezervace",
  },
  leadTopics: {
    quote: "Žádost o cenovou nabídku",
    sourcing: "Žádost o zajištění motoru",
    fitment: "Ověření vhodnosti",
    trade: "Dotaz k obchodnímu účtu",
    delivery: "Dotaz k dopravě",
    condition: "Dotaz ke stavu",
  },
  leadSubject: (label, ref) => `přijali jsme váš požadavek: ${label} (${ref})`,
  leadThanks: (label, engine, ref) => `Děkujeme. Váš požadavek jsme přijali (${label}${engine ? `, ${engine}` : ""}). Vaše referenční číslo je ${ref}.`,
  leadHold: (until, holdRef) => `Nabídka je pro vás rezervována do ${until} (rezervace ${holdRef}).`,
  leadNext: "Odpoví vám člen našeho týmu e-mailem. Dostupnost, cenu a vhodnost potvrzujeme písemně dříve, než se cokoli objedná.",
  toBeConfirmed: "bude potvrzeno",
  deliveryTo: (country) => `Doprava – ${country}`,
  totalInclVat: "Celkem s DPH",
  bank: { holder: "Majitel účtu", iban: "IBAN", bic: "BIC", bank: "Banka", amount: "Částka", reference: "Reference platby" },
  payCard: "Zaplaťte bezpečně kartou na stránce objednávky:",
  payTransfer: "Zaplaťte prosím bankovním převodem a uveďte přesně tuto referenci:",
  orderPage: "Stránka vaší objednávky:",
  placed: {
    subject: (ref) => `Vaše objednávka ${ref}`,
    thanks: (name, ref, until) => `Děkujeme, ${name}. Vaši objednávku ${ref} jsme přijali a motor je pro vás rezervován${until ? ` do ${until}` : ""}.`,
    pending: "Než cokoli zaplatíte, potvrdíme vhodnost pro vaše vozidlo a cenu dopravy. Ozveme se vám e-mailem; do té doby není nic splatné.",
  },
  confirmed: { subject: (ref) => `Objednávka ${ref} potvrzena: připravena k platbě`, line: (ref) => `Vaši objednávku ${ref} jsme potvrdili.` },
  paid: {
    subject: (ref) => `Platba za objednávku ${ref} přijata`,
    line: (amount, ref) => `Přijali jsme ${amount} za objednávku ${ref}. Nyní ji připravujeme k odeslání a ozveme se se sledovacím číslem.`,
  },
  shipped: {
    subject: (ref) => `Objednávka ${ref} je na cestě`,
    line: (ref, carrier) => `Vaše objednávka ${ref} byla předána dopravci${carrier ? ` ${carrier}` : ""}.`,
    trackingNumber: "Sledovací číslo",
    tracking: "Sledování zásilky",
    inspect: "Při doručení zásilku prosím zkontrolujte a případné poškození zapište do dodacího listu ještě před podpisem.",
  },
  delivered: {
    subject: (ref) => `Objednávka ${ref} doručena: jak to dopadlo?`,
    line: (ref, shop) => `Podle našich záznamů byla objednávka ${ref} doručena. Děkujeme, že jste nakoupili u ${shop}.`,
    problem: "Pokud něco s motorem nebo doručením není v pořádku, odpovězte na tento e-mail a vyřešíme to.",
    review:
      "Máte-li chvíli, napište ostatním kupujícím, jak to proběhlo. Recenzi lze napsat pouze z tohoto soukromého odkazu, takže každá recenze na našem webu pochází ze skutečné doručené objednávky. Zveřejňujeme dobré i špatné:",
  },
  cancelled: { subject: (ref) => `Objednávka ${ref} zrušena`, line: (ref) => `Objednávka ${ref} byla zrušena a nic vám nebude účtováno.` },
  expired: {
    subject: (ref) => `Platnost objednávky ${ref} vypršela`,
    line: (ref) => `Rezervace objednávky ${ref} vypršela před zaplacením, proto byl motor uvolněn. Pokud o něj stále máte zájem, odpovězte na tento e-mail.`,
  },
  refunded: {
    subject: (ref) => `Vrácení platby za objednávku ${ref}`,
    line: (amount, ref) => `Vrátili jsme ${amount} za objednávku ${ref}. Vrácení na kartu se obvykle projeví do 5–10 pracovních dnů.`,
  },
};

const de: MailTexts = {
  hello: (name) => `Guten Tag ${name},`,
  leadKinds: {
    quote: "Angebotsanfrage",
    question: "Frage",
    compatibility: "Kompatibilitätsprüfung",
    sourcing: "Beschaffungsanfrage",
    trade: "Antrag auf ein Händlerkonto",
    contact: "Nachricht",
    delivery: "Anfrage zu Lieferkosten",
    reservation: "Reservierung",
  },
  leadTopics: {
    quote: "Angebotsanfrage",
    sourcing: "Beschaffungsanfrage",
    fitment: "Passungsprüfung",
    trade: "Anfrage zum Händlerkonto",
    delivery: "Anfrage zur Lieferung",
    condition: "Anfrage zum Zustand",
  },
  leadSubject: (label, ref) => `wir haben Ihre Anfrage erhalten: ${label} (${ref})`,
  leadThanks: (label, engine, ref) => `Vielen Dank. Wir haben Ihre Anfrage erhalten (${label}${engine ? `, ${engine}` : ""}). Ihre Referenznummer lautet ${ref}.`,
  leadHold: (until, holdRef) => `Das Angebot ist bis ${until} für Sie reserviert (Reservierung ${holdRef}).`,
  leadNext: "Ein Mitglied unseres Teams antwortet Ihnen per E-Mail. Verfügbarkeit, Preis und Passung bestätigen wir schriftlich, bevor etwas bestellt wird.",
  toBeConfirmed: "wird noch bestätigt",
  deliveryTo: (country) => `Lieferung – ${country}`,
  totalInclVat: "Gesamt inkl. MwSt.",
  bank: { holder: "Kontoinhaber", iban: "IBAN", bic: "BIC", bank: "Bank", amount: "Betrag", reference: "Verwendungszweck" },
  payCard: "Zahlen Sie sicher per Karte auf Ihrer Bestellseite:",
  payTransfer: "Bitte zahlen Sie per Banküberweisung und geben Sie den Verwendungszweck genau an:",
  orderPage: "Ihre Bestellseite:",
  placed: {
    subject: (ref) => `Ihre Bestellung ${ref}`,
    thanks: (name, ref, until) => `Vielen Dank, ${name}. Wir haben Ihre Bestellung ${ref} erhalten, und der Motor ist${until ? ` bis ${until}` : ""} für Sie reserviert.`,
    pending: "Bevor etwas berechnet wird, bestätigen wir die Passung für Ihr Fahrzeug und den Lieferpreis. Sie hören per E-Mail von uns; bis dahin ist nichts fällig.",
  },
  confirmed: { subject: (ref) => `Bestellung ${ref} bestätigt: bereit zur Zahlung`, line: (ref) => `Wir haben Ihre Bestellung ${ref} bestätigt.` },
  paid: {
    subject: (ref) => `Zahlung für ${ref} eingegangen`,
    line: (amount, ref) => `Wir haben ${amount} für die Bestellung ${ref} erhalten. Wir bereiten sie nun für den Versand vor und melden uns mit der Sendungsverfolgung.`,
  },
  shipped: {
    subject: (ref) => `Bestellung ${ref} ist unterwegs`,
    line: (ref, carrier) => `Ihre Bestellung ${ref} wurde an ${carrier ?? "den Spediteur"} übergeben.`,
    trackingNumber: "Sendungsnummer",
    tracking: "Sendungsverfolgung",
    inspect: "Bitte prüfen Sie die Sendung bei der Zustellung und vermerken Sie Schäden auf dem Lieferschein, bevor Sie unterschreiben.",
  },
  delivered: {
    subject: (ref) => `Bestellung ${ref} zugestellt: Wie ist es gelaufen?`,
    line: (ref, shop) => `Laut unseren Unterlagen wurde die Bestellung ${ref} zugestellt. Vielen Dank für Ihren Kauf bei ${shop}.`,
    problem: "Falls mit dem Motor oder der Lieferung etwas nicht stimmt, antworten Sie auf diese E-Mail, und wir kümmern uns darum.",
    review:
      "Wenn Sie einen Moment Zeit haben, berichten Sie anderen Käufern, wie es gelaufen ist. Bewertungen können nur über diesen privaten Link geschrieben werden, daher stammt jede Bewertung auf unserer Website von einer echten, zugestellten Bestellung. Wir veröffentlichen gute wie schlechte:",
  },
  cancelled: { subject: (ref) => `Bestellung ${ref} storniert`, line: (ref) => `Die Bestellung ${ref} wurde storniert, es wird nichts berechnet.` },
  expired: {
    subject: (ref) => `Bestellung ${ref} ist abgelaufen`,
    line: (ref) =>
      `Die Reservierung der Bestellung ${ref} ist vor der Zahlung abgelaufen, der Motor wurde daher freigegeben. Antworten Sie auf diese E-Mail, wenn Sie ihn weiterhin möchten.`,
  },
  refunded: {
    subject: (ref) => `Erstattung für ${ref}`,
    line: (amount, ref) => `Wir haben ${amount} für die Bestellung ${ref} erstattet. Erstattungen auf die Karte erscheinen in der Regel innerhalb von 5–10 Werktagen.`,
  },
};

export const mailTexts: Record<Locale, MailTexts> = { en, sk, cs, de };
