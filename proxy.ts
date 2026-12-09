import { NextResponse, type NextRequest } from "next/server";
import { buildCsp, newNonce } from "@/lib/csp";

const HTTPS_SITE = /^https:\/\/(?!localhost)/.test(process.env.NEXT_PUBLIC_SITE_URL ?? "");
const DEV = process.env.NODE_ENV === "development";

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (pathname.startsWith("/admin") && pathname !== "/admin/login" && !req.cookies.get("em_admin")) {
    return NextResponse.redirect(new URL("/admin/login", req.url));
  }

  const nonce = newNonce();
  const csp = buildCsp(nonce, { dev: DEV, https: HTTPS_SITE });
  // The request copy is how the renderer learns the nonce; a value sent by the client is overwritten.
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("content-security-policy", csp);
  return res;
}

export const config = {
  // Every page. Not the API (JSON, with its own fixed policy in next.config.ts), build assets or files.
  // Uploaded photos (/media) are files too: never a document, so they get the fixed policy as well.
  matcher: ["/((?!api/|media/|_next/static|_next/image|\\.well-known/|.*\\.(?:png|jpg|jpeg|webp|avif|svg|ico|gif|woff2|txt|xml|webmanifest|map)$).*)"],
};
