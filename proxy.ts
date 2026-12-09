import { NextResponse, type NextRequest } from "next/server";
import { LOCALE_HEADER, routeLocale } from "@/i18n/config";
import { analyticsOrigin } from "@/lib/analytics/core";
import { buildCsp, newNonce } from "@/lib/csp";

const ORDER_PAGE = /^\/orders\/EM-[0-9A-F]{8}$/;
const HTTPS_SITE = /^https:\/\/(?!localhost)/.test(process.env.NEXT_PUBLIC_SITE_URL ?? "");
const DEV = process.env.NODE_ENV === "development";
// Usage statistics are posted by the page itself to one configured endpoint (lib/analytics/core.ts).
const ANALYTICS = analyticsOrigin();

export function proxy(req: NextRequest) {
  const { pathname, searchParams } = req.nextUrl;

  if (pathname.startsWith("/admin") && pathname !== "/admin/login" && !req.cookies.get("em_admin")) {
    return NextResponse.redirect(new URL("/admin/login", req.url));
  }

  // The language is the first part of the address (/sk/engines); English has none. The application's routes
  // know nothing of it: they are shown the address without the prefix and told the language in a header.
  const routed = routeLocale(pathname);
  if (routed.redirect) {
    const to = req.nextUrl.clone();
    to.pathname = routed.redirect;
    return NextResponse.redirect(to, 308);
  }

  const nonce = newNonce();
  const csp = buildCsp(nonce, { dev: DEV, https: HTTPS_SITE, connect: ANALYTICS ? [ANALYTICS] : [] });
  // The request copy is how the renderer learns the nonce and the language; values sent by the client are overwritten.
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);
  headers.set(LOCALE_HEADER, routed.locale);

  let path = routed.path;
  // An order link from an e-mail carries the secret in its address. It is handed to a route that checks it,
  // stores it in a cookie only that order's pages receive, and redirects to the same address without it —
  // so the secret does not stay in the address bar, the history, a screenshot or a shared link.
  if (ORDER_PAGE.test(path) && searchParams.has("t")) path = `${path}/open`;

  let res: NextResponse;
  if (path === pathname) {
    res = NextResponse.next({ request: { headers } });
  } else {
    const to = req.nextUrl.clone();
    to.pathname = path;
    res = NextResponse.rewrite(to, { request: { headers } });
  }
  res.headers.set("content-security-policy", csp);
  return res;
}

export const config = {
  // Every page. Not the API (JSON, with its own fixed policy in next.config.ts), build assets or files.
  // Uploaded photos (/media) are files too: never a document, so they get the fixed policy as well.
  matcher: ["/((?!api/|media/|_next/static|_next/image|\\.well-known/|.*\\.(?:png|jpg|jpeg|webp|avif|svg|ico|gif|woff2|txt|xml|webmanifest|map)$).*)"],
};
