import type { Instrumentation } from "next";

/** Runs once when a server starts. A production or staging server with unsafe configuration refuses to start. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  const { checkConfig } = await import("@/lib/env");
  const report = checkConfig();
  for (const w of report.warnings) console.warn(JSON.stringify({ level: "warn", at: new Date().toISOString(), msg: `config: ${w}` }));
  if (report.errors.length) {
    for (const e of report.errors) console.error(JSON.stringify({ level: "error", at: new Date().toISOString(), msg: `config: ${e}` }));
    // Demo mode in a setting it may not run in stops any server, wherever it is.
    const { demoProblems } = await import("@/lib/demo");
    if (demoProblems().length) throw new Error("Refusing to start: demo mode is not allowed with this configuration. See the log lines above.");
    if (report.env === "production" || report.env === "staging") {
      throw new Error(`Refusing to start: ${report.errors.length} configuration error(s) for ${report.env}. See the log lines above.`);
    }
  }
}

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const { redact } = await import("@/lib/log");
  const e = err as Error & { digest?: string };
  const entry = {
    level: "error",
    at: new Date().toISOString(),
    message: redact(e?.message ?? String(err)),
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
