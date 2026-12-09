/**
 * Content Security Policy for rendered pages. A fresh nonce per request: only scripts that carry it run, so
 * markup injected into a page (a stored value that escapes, a compromised dependency writing HTML) cannot
 * execute. Next.js reads the nonce from the request's policy header and puts it on its own scripts.
 *
 * No imports: the proxy loads this file on every request.
 */

export type CspOptions = {
  /** Development needs eval for React's debugging, a websocket for hot reload and unmarked style elements for the overlay. */
  dev: boolean;
  /** Sites served over https ask the browser to upgrade any stray http request. */
  https: boolean;
  /** Other origins the page may send requests to: the statistics endpoint, when one is configured. */
  connect?: string[];
};

export const newNonce = () => Buffer.from(crypto.randomUUID()).toString("base64");

export function buildCsp(nonce: string, { dev, https, connect = [] }: CspOptions): string {
  return [
    "default-src 'self'",
    // 'strict-dynamic' lets a script that carries the nonce load its own chunks; host allowlists are ignored
    // by browsers that understand it, and 'self' remains for the few that do not.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    // Style elements need the nonce. Style attributes cannot carry one and the pages set custom properties
    // with them (animation delays, image positions); an attribute can restyle one element but not run code.
    "style-src 'self' 'unsafe-inline'",
    // Development tooling (the error overlay, hot reload) injects style elements of its own, without a nonce.
    `style-src-elem 'self' ${dev ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self'",
    `connect-src 'self'${connect.map((o) => ` ${o}`).join("")}${dev ? " ws: wss:" : ""}`,
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://checkout.stripe.com",
    "frame-ancestors 'none'",
    ...(https ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}
