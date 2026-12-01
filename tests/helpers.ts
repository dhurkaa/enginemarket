import { expect, type Page, type Request } from "@playwright/test";

/** The featured BMW B58B30B from the seed inventory: ten photographs, white backdrop, cut-outs built. */
export const B58 = { id: "em-0001", path: "/engines/b58b30b-bmw-em-0001", label: "BMW B58B30B", code: "B58B30B" };

/** Every page in the main navigation, with its headline and the nav item it lights up. */
export const PAGES = [
  { path: "/engines", nav: "Engines", h1: "Our engine inventory." },
  { path: "/sourcing", nav: "Sourcing", h1: "Can’t find the engine you need?" },
  { path: "/workshops", nav: "Workshops", h1: "Trade accounts for workshops." },
  { path: "/standards", nav: "Standards", h1: "Engine grading and inspection." },
  { path: "/delivery", nav: "Delivery", h1: "Delivery across Europe." },
  { path: "/about", nav: "About", h1: "A European partner in engine supply." },
  { path: "/contact", nav: "Contact", h1: "Contact us." },
] as const;

export const ALL_PATHS = ["/", ...PAGES.map((p) => p.path), B58.path, "/legal/privacy"];

/** The lead reference shown after a send: Q- and eight hex digits. */
export const REF = /Q-[0-9A-F]{8}/;

/**
 * The API allows six enquiries per address in ten minutes. Each test sends from its own address (the
 * server keeps a client's X-Forwarded-For), so one test never uses up another's allowance, even against a
 * reused server that still remembers an earlier run.
 */
const run = 20 + Math.floor(Math.random() * 200);
let ipSeq = 0;
export function freshIp() {
  ipSeq += 1;
  return `10.${run}.${Math.floor(ipSeq / 250)}.${(ipSeq % 250) + 1}`;
}
export const ownAddress = (page: Page) => page.setExtraHTTPHeaders({ "x-forwarded-for": freshIp() });

/** A new email per call, so the 15-minute duplicate check never folds two tests into one lead. */
export const person = (tag: string) => ({
  name: "Jana Novak",
  email: `jana.${tag}.${Date.now()}@garage.example`,
  phone: "+421 900 123 456",
});

/** The form treats a send within 2.5 s of opening as automated. People take longer; so do these tests. */
export async function actLikeAPerson(openedAt: number) {
  const wait = 2700 - (Date.now() - openedAt);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}

export async function fillEnquiry(page: Page, p: ReturnType<typeof person>, message = "Looking for this engine with delivery to Bratislava.") {
  const form = page.getByTestId("lead-form-contact");
  await form.getByLabel("Your name").fill(p.name);
  await form.getByLabel("Email address").fill(p.email);
  await form.getByLabel("Phone number").fill(p.phone);
  await form.getByLabel("Your message").fill(message);
  await form.getByRole("checkbox", { name: /I agree that EngineMarket stores these details/ }).check();
}

/** The form’s own message line (Next.js also renders a role=alert route announcer). */
export const formAlert = (page: Page) => page.locator(".form-status");

export const sendButton = (page: Page) => page.getByTestId("lead-form-contact").getByRole("button", { name: /Send enquiry|Sending/ });

/** Body of the next POST to /api/leads. */
export async function nextLeadPost(page: Page, act: () => Promise<void>): Promise<Record<string, unknown>> {
  const [req] = await Promise.all([page.waitForRequest((r: Request) => r.url().endsWith("/api/leads") && r.method() === "POST"), act()]);
  return req.postDataJSON() as Record<string, unknown>;
}

/** The catalogue cards on the page, as { maker, code, kind }. */
export async function cards(page: Page) {
  await page.waitForLoadState("domcontentloaded");
  const items = page.locator("ul.cards > li");
  const n = await items.count();
  const out: { maker: string; code: string; kind: string }[] = [];
  for (let i = 0; i < n; i++) {
    const c = items.nth(i);
    out.push({
      maker: (await c.locator(".card__maker").textContent())?.trim() ?? "",
      code: (await c.locator(".card__code").textContent())?.trim() ?? "",
      kind: (await c.locator(".card__kind").textContent())?.trim() ?? "",
    });
  }
  return out;
}

export const resultCount = (page: Page) => page.getByRole("status").filter({ hasText: /\d+ results?/ });

export async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

/** A valid contact lead for the API, as the form sends it (startedAt in the past, so it reads as a person). */
export const leadBody = (tag: string, extra: Record<string, unknown> = {}) => ({
  kind: "contact",
  topic: "general",
  name: "Jana Novak",
  email: `jana.${tag}.${Date.now()}@garage.example`,
  phone: "",
  message: "Do you have this engine in stock?",
  consent: true,
  website: "",
  startedAt: Date.now() - 60_000,
  ...extra,
});
