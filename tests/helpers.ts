import { expect, type BrowserContext, type Page, type Request } from "@playwright/test";

export const B58 = { id: "em-0001", path: "/engines/b58b30b-bmw-em-0001", label: "BMW B58B30B", code: "B58B30B" };

export const PAGES = [
  { path: "/engines", nav: "Engines", h1: "Engine inventory" },
  { path: "/sourcing", nav: "Sourcing", h1: "Can’t find the engine you need?" },
  { path: "/workshops", nav: "Workshops", h1: "Trade accounts for workshops" },
  { path: "/standards", nav: "Standards", h1: "Engine grading and inspection" },
  { path: "/delivery", nav: "Delivery", h1: "Delivery across Europe" },
  { path: "/about", nav: "About", h1: "About EngineMarket" },
  { path: "/contact", nav: "Contact", h1: "Contact us" },
] as const;

export const ALL_PATHS = ["/", ...PAGES.map((p) => p.path), B58.path, "/legal/privacy"];

export const REF = /Q-[0-9A-F]{8}/;

const run = 20 + Math.floor(Math.random() * 200);
let ipSeq = 0;
export function freshIp() {
  ipSeq += 1;
  return `10.${run}.${Math.floor(ipSeq / 250)}.${(ipSeq % 250) + 1}`;
}
/**
 * What a browser adds to a form or fetch of its own. The API refuses a state-changing request that does not
 * say where it comes from, so tests that post without a browser say it explicitly.
 */
export const SAME_ORIGIN = { origin: `http://localhost:${process.env.E2E_PORT ?? 3100}` };

export const ownAddress = (page: Page) => page.setExtraHTTPHeaders({ "x-forwarded-for": freshIp() });

export const person = (tag: string) => ({
  name: "Jana Novak",
  email: `jana.${tag}.${Date.now()}@garage.example`,
  phone: "+421 900 123 456",
});

/**
 * When a form on this page started counting. Forms note the time they become interactive and the server refuses
 * one sent sooner than a person could fill it; on a busy machine that moment can be well after the page loaded.
 */
export async function whenInteractive(page: Page): Promise<number> {
  await page.locator("html[data-ready]").waitFor();
  return Date.now();
}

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

export const formAlert = (page: Page) => page.locator(".form-status");

export const sendButton = (page: Page) => page.getByTestId("lead-form-contact").getByRole("button", { name: /Send enquiry|Sending/ });

export async function nextLeadPost(page: Page, act: () => Promise<void>): Promise<Record<string, unknown>> {
  const [req] = await Promise.all([page.waitForRequest((r: Request) => r.url().endsWith("/api/leads") && r.method() === "POST"), act()]);
  return req.postDataJSON() as Record<string, unknown>;
}

export async function cards(page: Page) {
  await page.waitForLoadState("domcontentloaded");
  const items = page.locator("#results ul.cards > li");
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
  // On failure, name what sticks out: elements whose right edge passes the viewport without sitting in a
  // horizontal scroller of their own.
  const { overflow, offenders } = await page.evaluate(() => {
    const doc = document.documentElement;
    const overflow = doc.scrollWidth - doc.clientWidth;
    const offenders: string[] = [];
    if (overflow > 0) {
      const inScroller = (el: Element) => {
        for (let n = el.parentElement; n; n = n.parentElement) if (/(auto|scroll|hidden)/.test(getComputedStyle(n).overflowX)) return true;
        return false;
      };
      for (const el of document.querySelectorAll("*")) {
        const r = el.getBoundingClientRect();
        if (r.right > doc.clientWidth + 0.5 && r.width > 0 && !inScroller(el))
          offenders.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 80)} right=${Math.round(r.right)}`);
      }
    }
    return { overflow, offenders: offenders.slice(0, 10) };
  });
  expect(overflow, offenders.join("\n")).toBeLessThanOrEqual(0);
}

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

/** The cookie that lets a browser see one order: HttpOnly, scoped to that order's addresses. */
export async function orderCookieOf(context: BrowserContext, ref: string) {
  const found = (await context.cookies()).filter((c) => c.name === "em_order" && c.path === `/orders/${ref}`);
  expect(found, `order cookie for ${ref}`).toHaveLength(1);
  return found[0];
}
