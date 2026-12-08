// AES-256-GCM sealing for small secrets kept in the database (order link tokens, two-factor secrets).
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { sessionSecret } from "@/lib/env";

// "orders" keeps the derivation used since version 1, so links already sent keep working.
const keyFor = (purpose: "orders" | "totp") =>
  createHash("sha256")
    .update(purpose === "orders" ? sessionSecret() : `totp:${sessionSecret()}`)
    .digest();

export function seal(plain: string, purpose: "orders" | "totp" = "orders"): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", keyFor(purpose), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64url")).join(".");
}

export function unseal(sealed: string, purpose: "orders" | "totp" = "orders"): string {
  const [iv, tag, enc] = sealed.split(".").map((s) => Buffer.from(s, "base64url"));
  const d = createDecipheriv("aes-256-gcm", keyFor(purpose), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}
