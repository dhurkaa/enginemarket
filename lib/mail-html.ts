// The branded HTML part of a mail, built from its plain text.
//
// Every mail is written once, as plain text (lib/orders/mails.ts, lib/leads/service.ts). That text is the mail:
// it is what the outbox stores, what the admin shows and what a privacy export contains. The HTML part is the
// same content, laid out: derived here, at delivery, by rules that follow how the texts are written. Nothing
// is added that the text does not say, and a block the rules do not recognise is set as a paragraph, so a
// mail can never lose a line by being laid out.
//
// The rules:
//   blocks are separated by an empty line;
//   a block of lines that start with two spaces and hold "name  value" is a table of amounts, whose last row
//     (when there are several) is the total;
//   "Name: value" lines are a table of facts;
//   an address on a line of its own, or after "Label: ", is a button;
//   the last block "<site> · <address>" is the footer.
//
// Written for mail programs: tables for layout, every style inline, no images, no scripts, no remote
// anything. The mark is type, so a mail program that blocks images shows the mail as it is meant.

export interface MailHtmlInput {
  subject: string;
  text: string;
  /** Shown in the header band; the site's name. */
  brand: string;
  /** BCP 47 language of the text, for screen readers. */
  lang?: string;
}

const C = {
  page: "#eceeef",
  card: "#ffffff",
  head: "#0b0e10",
  ink: "#121518",
  muted: "#4f585e",
  line: "#d9dee1",
  red: "#d71935",
  redText: "#b0122a",
  wash: "#f4f6f7",
};
const SANS = "Manrope, 'Helvetica Neue', Helvetica, Arial, sans-serif";
const MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";

/** The brand in the mail head, in the approved wordmark's colours: red E and M. Other names print plainly. */
function brandHtml(brand: string): string {
  if (brand !== "EngineMarket") return escapeHtml(brand);
  return `<span style="color:${C.red};">E</span>ngine<span style="color:${C.red};">M</span>arket`;
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const URL_RE = /https?:\/\/[^\s<>"']+/g;
const URL_ONLY = /^https?:\/\/[^\s<>"']+$/;
// A fact is "Name: value" with a short name: a sentence that happens to hold a colon stays a sentence.
const FACT = /^([^:.,!?\n]{1,48}): (\S.*)$/;
const isFact = (line: string) => {
  const m = line.match(FACT);
  return m && m[1].trim().split(/\s+/).length <= 5 ? m : null;
};
const AMOUNT = /^ {2}(\S.*?) {2,}(\S.*)$/;

/** An address without the punctuation a sentence put after it. */
function splitTrailing(url: string): [string, string] {
  const m = url.match(/[.,;:!?)]+$/);
  return m ? [url.slice(0, -m[0].length), m[0]] : [url, ""];
}

/** Only http and https addresses become links; anything else stays text. */
function safeHref(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

/** What a link shows: the address without its scheme and without the query, which can hold a private key. */
export function displayUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname === "/" ? "" : u.pathname}${u.hash}`;
  } catch {
    return url;
  }
}

/** Text with its addresses made into links. */
function inline(text: string): string {
  let out = "";
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const [url, tail] = splitTrailing(m[0]);
    const href = safeHref(url);
    out += escapeHtml(text.slice(last, m.index));
    out += href ? `<a href="${escapeHtml(href)}" style="color:${C.redText};text-decoration:underline;">${escapeHtml(displayUrl(url))}</a>${escapeHtml(tail)}` : escapeHtml(m[0]);
    last = m.index + m[0].length;
  }
  return out + escapeHtml(text.slice(last));
}

const p = (html: string, extra = "") => `<p style="margin:0 0 16px;${extra}">${html}</p>`;

// A mail has one main action. The first button is the solid one; any after it are outlined. The two styles
// are filled in once the whole mail is laid out (paintButtons), because a block does not know what came before.
const BTN_BOX = "@@button-box@@";
const BTN_INK = "@@button-ink@@";

function button(url: string, label: string): string {
  const href = safeHref(url);
  if (!href) return p(escapeHtml(url));
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;"><tr><td style="${BTN_BOX}border-radius:6px;"><a href="${escapeHtml(
    href,
  )}" style="display:inline-block;padding:12px 21px;font-family:${SANS};font-size:15px;font-weight:700;line-height:1.2;${BTN_INK}text-decoration:none;">${escapeHtml(label)}</a></td></tr></table>`;
}

function paintButtons(html: string): string {
  return html
    .split(BTN_BOX)
    .map((part, i) => {
      if (i === 0) return part;
      const solid = i === 1;
      const box = solid ? `background:${C.red};border:1px solid ${C.red};` : `background:${C.card};border:1px solid ${C.ink};`;
      return box + part.replace(BTN_INK, `color:${solid ? "#ffffff" : C.ink};`);
    })
    .join("");
}

function table(rows: [string, string][], kind: "amounts" | "facts"): string {
  const total = kind === "amounts" && rows.length > 1 ? rows.length - 1 : -1;
  const body = rows
    .map(([k, v], i) => {
      const strong = i === total;
      const border = i === rows.length - 1 ? "" : `border-bottom:1px solid ${C.line};`;
      const top = strong ? `border-top:2px solid ${C.ink};` : "";
      const name = `padding:10px 12px 10px 0;${border}${top}vertical-align:top;color:${strong ? C.ink : C.muted};font-weight:${strong ? 700 : 400};`;
      const value = `padding:10px 0;${border}${top}vertical-align:top;text-align:right;color:${C.ink};font-family:${MONO};font-size:14px;font-weight:${strong ? 700 : 500};${
        kind === "amounts" ? "white-space:nowrap;" : "word-break:break-word;"
      }`;
      return `<tr><td style="${name}">${escapeHtml(k)}</td><td style="${value}">${inline(v)}</td></tr>`;
    })
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px;border-top:1px solid ${C.line};border-bottom:1px solid ${C.line};font-family:${SANS};font-size:15px;line-height:1.45;">${body}</table>`;
}

/** A label short enough to stand on a button; a long sentence stays a sentence and the button shows the address. */
const buttonLabel = (label: string, url: string) => (label && label.length <= 28 ? label : displayUrl(url));

function block(lines: string[]): string {
  if (lines.every((l) => AMOUNT.test(l)))
    return table(
      lines.map((l) => l.match(AMOUNT)!.slice(1, 3) as [string, string]),
      "amounts",
    );

  let out = "";
  let prose: string[] = [];
  let facts: [string, string][] = [];
  const flushProse = () => {
    if (prose.length) out += p(prose.map(inline).join("<br>"));
    prose = [];
  };
  const flushFacts = () => {
    if (facts.length) out += table(facts, "facts");
    facts = [];
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (URL_ONLY.test(line)) {
      // The sentence before it says what the address is for; a short one becomes the button's words.
      const lead = prose.length ? prose[prose.length - 1].replace(/:$/, "") : "";
      const short = lead.length > 0 && lead.length <= 28;
      if (short) prose.pop();
      flushProse();
      flushFacts();
      out += button(line, buttonLabel(short ? lead : "", line));
      continue;
    }
    const fact = isFact(line);
    if (fact && URL_ONLY.test(fact[2])) {
      flushProse();
      flushFacts();
      if (fact[1].length > 28) out += p(escapeHtml(fact[1]));
      out += button(fact[2], buttonLabel(fact[1], fact[2]));
      continue;
    }
    if (fact) {
      flushProse();
      facts.push([fact[1], fact[2]]);
      continue;
    }
    flushFacts();
    prose.push(line);
  }
  flushProse();
  flushFacts();
  return out;
}

export function mailHtml({ subject, text, brand, lang }: MailHtmlInput): string {
  const blocks = text
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n/)
    .map((b) => b.split("\n").filter((l) => l.trim() !== ""))
    .filter((b) => b.length > 0);

  // "<site> · <address>" at the very end is the signature; it goes below the card.
  let footer = "";
  const last = blocks[blocks.length - 1];
  const sign = last?.length === 1 ? last[0].match(/^(.{1,60}) · (https?:\/\/\S+)$/) : null;
  if (sign) {
    blocks.pop();
    const href = safeHref(sign[2]);
    footer = href
      ? `${escapeHtml(sign[1])} · <a href="${escapeHtml(href)}" style="color:${C.muted};text-decoration:underline;">${escapeHtml(displayUrl(sign[2]))}</a>`
      : escapeHtml(last[0]);
  }

  // The heading is the subject without the "<site>: " the subject line needs in an inbox and the header band already says.
  const heading = subject.startsWith(`${brand}: `) ? subject.slice(brand.length + 2) : subject;
  const title = heading.charAt(0).toUpperCase() + heading.slice(1);
  const preview = blocks
    .slice(0, 2)
    .map((b) => b.join(" ").trim())
    .join(" ")
    .slice(0, 140);

  return `<!doctype html>
<html${lang ? ` lang="${escapeHtml(lang)}"` : ""}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:${C.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.page};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;">
<tr><td style="background:${C.head};padding:20px 28px;border-radius:10px 10px 0 0;font-family:${SANS};font-size:19px;line-height:1;font-weight:800;letter-spacing:-0.01em;color:#ffffff;">${brandHtml(brand)}</td></tr>
<tr><td style="background:${C.card};padding:32px 28px 16px;border-radius:0 0 10px 10px;font-family:${SANS};font-size:16px;line-height:1.55;color:${C.ink};">
<h1 style="margin:0 0 20px;font-family:${SANS};font-size:22px;line-height:1.25;font-weight:800;letter-spacing:-0.01em;color:${C.ink};">${escapeHtml(title)}</h1>
${paintButtons(blocks.map(block).join("\n"))}
</td></tr>
${footer ? `<tr><td style="padding:18px 28px 0;font-family:${SANS};font-size:13px;line-height:1.5;color:${C.muted};">${footer}</td></tr>` : ""}
</table>
</td></tr>
</table>
</body>
</html>
`;
}

/** The words of an HTML mail as a reader would get them: for tests that compare it with the plain text. */
export function htmlWords(html: string): string {
  return html
    .replace(/<head>[\s\S]*?<\/head>/, " ")
    .replace(/<div style="display:none[\s\S]*?<\/div>/, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}
