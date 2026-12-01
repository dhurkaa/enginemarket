import type { Instrumentation } from "next";

/**
 * Server error reporting. Every error the server captures is written as one JSON line (host log drains can
 * alert on `"level":"error"`), and, when ERROR_WEBHOOK_URL is set, posted there too: Sentry, Better Stack,
 * a Slack webhook or similar. No personal data is sent: path, method, route and the error only.
 */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const e = err as Error & { digest?: string };
  const entry = {
    level: "error",
    at: new Date().toISOString(),
    message: e?.message ?? String(err),
    digest: e?.digest,
    method: request.method,
    path: request.path.split("?")[0],
    route: context.routePath,
    kind: context.routeType,
  };
  console.error(JSON.stringify(entry));
  const hook = process.env.ERROR_WEBHOOK_URL;
  if (hook) {
    try {
      await fetch(hook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(entry), signal: AbortSignal.timeout(3000) });
    } catch {
      // reporting must never break the request it reports on
    }
  }
};
