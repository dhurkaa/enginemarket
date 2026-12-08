import type { Instrumentation } from "next";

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
