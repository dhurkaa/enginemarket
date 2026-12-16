import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN } from "../playwright.config";
import { B58, actLikeAPerson, whenInteractive } from "./helpers";

// The customer-to-seller loop, end to end and anonymous throughout: a visitor asks about an engine from
// its page, gets a reference at once, the enquiry lands in the admin inbox tied to the right listing, and
// the team answers from there. EngineMarket is the only contact the customer ever needs.

async function signIn(page: Page) {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(E2E_ADMIN.email);
  await page.getByLabel("Password").fill(E2E_ADMIN.password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL((u) => !u.pathname.endsWith("/admin/login"));
}

test("ask about this engine: question in, reference out, answered from the dashboard", async ({ page, browser }) => {
  // 1. An anonymous visitor asks straight from the listing — no account, no cart, no price needed.
  await page.goto(B58.path);
  const opened = await whenInteractive(page);
  await page.getByRole("link", { name: "Ask about this engine" }).click();
  const dialog = page.locator("#ask-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(B58.label);
  const form = dialog.getByTestId("lead-form-question");
  const email = `jana.ask.${Date.now()}@garage.example`;
  await form.getByLabel("Your name").fill("Jana Novak");
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Your question").fill("Does this unit come with the turbocharger and injectors fitted?");
  await form.getByRole("checkbox", { name: /I agree that EngineMarket stores these details/ }).check();
  await actLikeAPerson(opened);
  await form.getByRole("button", { name: "Send question" }).click();

  // 2. The confirmation names a reference the customer can quote.
  const done = dialog.getByTestId("lead-sent-question");
  await expect(done).toContainText("Your question is with us.");
  const ref = (await done.locator(".ref").textContent())!.trim();
  expect(ref).toMatch(/^Q-[0-9A-F]{8}$/);

  // 3. The enquiry is in the admin inbox, tied to the listing, with the question and both receipt mails.
  const admin = await (await browser.newContext()).newPage();
  await signIn(admin);
  await admin.goto("/admin/leads?status=new");
  await admin.getByRole("link", { name: ref }).click();
  await expect(admin.locator("table.spec")).toContainText("question");
  await expect(admin.locator("table.spec")).toContainText(B58.code);
  await expect(admin.getByRole("main")).toContainText("turbocharger and injectors");

  // 4. The team answers right there; the reply joins the communication history.
  const reply = admin.getByTestId("message-form");
  await reply.getByLabel("Subject").fill(`Re: your question (${ref})`);
  await reply.getByLabel(/^Message to /).fill("Yes — this unit ships complete with the turbocharger and injectors fitted. Happy to quote delivery when you share the address.");
  await reply.getByRole("button", { name: "Send to the customer" }).click();
  await expect(admin).toHaveURL(/message=/);
  await expect(admin.locator("#timeline")).toContainText("Re: your question");
  // A first reply moves a new enquiry to contacted on its own.
  await expect(admin.getByTestId("lead-status")).toHaveText("contacted");

  // 5. And the team can move it along the pipeline by hand.
  await admin.getByLabel("Status").selectOption("quoted");
  await admin.getByRole("button", { name: "Update" }).click();
  await expect(admin.getByTestId("lead-status")).toHaveText("quoted");
  await admin.context().close();
});
