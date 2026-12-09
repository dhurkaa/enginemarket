import { site } from "@/config/site";
import { securityContact } from "@/lib/env";

export const dynamic = "force-dynamic";

const DAY = 86_400_000;

/**
 * RFC 9116: where to report a security problem. The contact is SECURITY_CONTACT when set (a mailto: or https:
 * address), otherwise the site's contact page — an address is never invented here. "Expires" is renewed on
 * every request, always about six months ahead, so the file cannot go stale on a running site.
 */
export function GET() {
  const expires = new Date(Math.floor(Date.now() / DAY) * DAY + 180 * DAY).toISOString();
  const lines = [`Contact: ${securityContact() ?? `${site.url}/contact`}`, `Expires: ${expires}`, "Preferred-Languages: en", `Canonical: ${site.url}/.well-known/security.txt`];
  return new Response(`${lines.join("\n")}\n`, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff" },
  });
}
