import { NextResponse, type NextRequest } from "next/server";

/**
 * An early, optimistic redirect for the admin: no session cookie, no admin page. This is a convenience only;
 * every admin page and Server Action checks the session itself (lib/auth.ts requireAdmin).
 */
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname.startsWith("/admin") && pathname !== "/admin/login" && !req.cookies.get("em_admin")) {
    return NextResponse.redirect(new URL("/admin/login", req.url));
  }
  return NextResponse.next();
}

export const config = { matcher: ["/admin/:path*"] };
