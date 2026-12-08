// Structured server logging. One JSON object per line, with personal data and secrets masked before anything
// is written: logs leave the server (host log drains, ERROR_WEBHOOK_URL) and are kept longer than orders need.

type Level = "info" | "warn" | "error";

const RULES: [RegExp, string][] = [
  [/\b(sk|rk|pk)_(live|test)_[A-Za-z0-9]{6,}/g, "[stripe-key]"],
  [/\bwhsec_[A-Za-z0-9]{6,}/g, "[webhook-secret]"],
  [/\bre_[A-Za-z0-9]{16,}/g, "[resend-key]"],
  [/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]"],
  [/([?&]t=)[A-Za-z0-9_-]+/g, "$1[token]"],
  [/\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,4})?\b/g, "[iban]"],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]"],
  [/(password|passwd|secret|token)(["']?\s*[:=]\s*["']?)[^"'\s,}]+/gi, "$1$2[redacted]"],
];

export function redact(input: string): string {
  let s = input;
  for (const [re, to] of RULES) s = s.replace(re, to);
  return s;
}

function describe(err: unknown): Record<string, unknown> {
  if (err instanceof Error) {
    const e = err as Error & { code?: string; digest?: string };
    return { error: redact(e.message), name: e.name, code: e.code, digest: e.digest, stack: e.stack ? redact(e.stack.split("\n").slice(0, 6).join("\n")) : undefined };
  }
  return { error: redact(String(err)) };
}

function write(level: Level, msg: string, data?: Record<string, unknown>, err?: unknown) {
  const entry: Record<string, unknown> = { level, at: new Date().toISOString(), msg: redact(msg) };
  if (data) entry.data = JSON.parse(redact(JSON.stringify(data)));
  if (err !== undefined) Object.assign(entry, describe(err));
  const line = JSON.stringify(entry);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.info(line);
}

export const log = {
  info: (msg: string, data?: Record<string, unknown>) => write("info", msg, data),
  warn: (msg: string, data?: Record<string, unknown>) => write("warn", msg, data),
  error: (msg: string, err?: unknown, data?: Record<string, unknown>) => write("error", msg, data, err),
};
