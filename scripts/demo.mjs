// The shop on invented listings, for showing it to someone:  npm run demo [-- --port 3005]
//
// Starts the development server in demo mode (lib/demo.ts): six fictional listings in a database that lives
// in memory and is gone when the server stops, the payment sandbox (no money), no mail provider (mails are
// printed to this terminal), and a banner on every page saying it is a demonstration.
//
// Whatever is in .env.local or in the shell is overridden here for everything that could reach real data
// or a real person: the database, the payment provider, the mail provider, the storage bucket. If any of
// them were still set, the server itself would refuse to start.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";

const args = process.argv.slice(2);
const at = args.indexOf("--port");
const port = at >= 0 ? Number(args[at + 1]) : 3000;
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("Usage: npm run demo [-- --port <number>]");
  process.exit(1);
}

const password = `demo-${randomBytes(9).toString("base64url")}-7a`;
const env = {
  ...process.env,
  DEMO_MODE: "true",
  APP_ENV: "development",
  // Sealed: nothing below may point at anything real.
  DATABASE_URL: "",
  PGLITE_DIR: "memory://",
  DB_AUTO_MIGRATE: "true",
  STRIPE_SECRET_KEY: "",
  STRIPE_WEBHOOK_SECRET: "",
  PAYMENTS_LIVE: "",
  PAYMENTS_SANDBOX: "true",
  RESEND_API_KEY: "",
  SMTP_HOST: "",
  MAIL_TO: "",
  MEDIA_STORE: "",
  ANALYTICS_PROVIDER: "",
  ERROR_WEBHOOK_URL: "",
  NEXT_PUBLIC_SITE_URL: `http://localhost:${port}`,
  SESSION_SECRET: randomBytes(32).toString("hex"),
  ADMIN_BOOTSTRAP_EMAIL: "demo@enginemarket.example",
  ADMIN_BOOTSTRAP_PASSWORD: password,
  NEXT_TELEMETRY_DISABLED: "1",
};

console.log(`
EngineMarket demo
  Shop    http://localhost:${port}
  Admin   http://localhost:${port}/admin    demo@enginemarket.example  /  ${password}

  Six invented listings in a database that exists only while this runs.
  Orders are paid in the sandbox (no money). Mails are printed here, not sent.
  Stop with Ctrl+C; everything is gone afterwards.
`);

const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const child = spawn(npx, ["next", "dev", "-p", String(port)], { stdio: "inherit", env, shell: process.platform === "win32" });
const stop = () => child.kill("SIGINT");
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
child.on("exit", (code) => process.exit(code ?? 0));
