import "server-only";

import { isDeployedEnv } from "@/lib/env";
import { log } from "@/lib/log";

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
}

export type MailMode = "resend" | "smtp" | "console";
export type MailOutcome = { mode: MailMode; delivered: boolean; error?: string; at: string };

const from = () => process.env.MAIL_FROM ?? "EngineMarket <sales@enginemarket.eu>";
export const salesInbox = () => process.env.MAIL_TO ?? "";

export function mailerMode(): MailMode {
  if (process.env.RESEND_API_KEY) return "resend";
  if (process.env.SMTP_HOST) return "smtp";
  return "console";
}

async function viaResend(mail: Mail) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: from(), to: [mail.to], subject: mail.subject, text: mail.text, html: mail.html, reply_to: mail.replyTo }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Resend answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

async function viaSmtp(mail: Mail) {
  const nodemailer = await import("nodemailer");
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  await transport.sendMail({ from: from(), to: mail.to, subject: mail.subject, text: mail.text, html: mail.html, replyTo: mail.replyTo });
}

export async function sendMail(mail: Mail): Promise<MailOutcome> {
  const mode = mailerMode();
  const at = new Date().toISOString();
  if (!mail.to) return { mode, delivered: false, error: "no recipient configured (MAIL_TO)", at };
  try {
    if (mode === "resend") await viaResend(mail);
    else if (mode === "smtp") await viaSmtp(mail);
    else {
      // On a development machine the whole mail is printed so it can be read; where customers are, only the
      // recipient's domain and the subject, because mail bodies hold order links, addresses and bank details.
      if (isDeployedEnv()) log.warn("mail not sent: no mail provider configured", { toDomain: mail.to.split("@")[1] ?? "", subject: mail.subject });
      else console.info(`\n[mail:console] NOT SENT (no mail provider configured)\n[mail:console] to ${mail.to}\n[mail:console] ${mail.subject}\n${mail.text}\n`);
      return { mode, delivered: false, at };
    }
    return { mode, delivered: true, at };
  } catch (err) {
    log.error("mail failed", err, { toDomain: mail.to.split("@")[1] ?? "", subject: mail.subject });
    return { mode, delivered: false, error: (err as Error).message.slice(0, 300), at };
  }
}

export function lines(fields: Record<string, string | number | undefined | null>): string {
  return Object.entries(fields)
    .filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== "")
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");
}
