// One command from a fresh clone to a running shop on this machine:  npm run local [-- --port 3001] [-- --prepare]
//
// It does, in order, only what is still missing:
//   1. checks the Node version the project needs;
//   2. installs the dependencies (npm ci) if node_modules is not there;
//   3. writes .env.local if there is none: a random session secret, the payment sandbox, and a local admin
//      account with a generated password, shown once;
//   4. starts the development server. The embedded database is created, migrated and filled with the stock
//      list on the first request.
//
// With --prepare it stops after step 3 (everything is ready, nothing is started).
//
// It never overwrites an existing .env.local, never touches a database other than the embedded one in
// .data/pglite, and uses only Node's own modules, so it runs before anything is installed.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const at = args.indexOf("--port");
const port = at >= 0 ? Number(args[at + 1]) : 3000;
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("Usage: npm run local [-- --port <number>] [-- --prepare]");
  process.exit(1);
}
const say = (line) => console.log(`[local] ${line}`);
const win = process.platform === "win32";
const run = (cmd, argv) => spawnSync(win ? `${cmd}.cmd` : cmd, argv, { cwd: root, stdio: "inherit", shell: win });

// 1. Node
const need = (JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).engines?.node ?? ">=20.9").replace(/[^\d.]/g, "");
const [needMajor, needMinor = 0] = need.split(".").map(Number);
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < needMajor || (major === needMajor && minor < needMinor)) {
  console.error(`[local] Node ${need} or newer is needed; this is ${process.versions.node}. See .nvmrc.`);
  process.exit(1);
}

// 2. Dependencies
if (!fs.existsSync(path.join(root, "node_modules", "next", "package.json"))) {
  say("installing dependencies (npm ci)…");
  const done = run("npm", ["ci"]);
  if (done.status !== 0) {
    console.error("[local] npm ci failed; nothing was started.");
    process.exit(done.status ?? 1);
  }
}

// 3. Settings for this machine
const envFile = path.join(root, ".env.local");
if (fs.existsSync(envFile)) {
  say(".env.local exists: left as it is.");
} else {
  const email = "owner@enginemarket.test";
  const password = `local-${randomBytes(12).toString("base64url")}-7a`;
  fs.writeFileSync(
    envFile,
    [
      "# Written by `npm run local`. For this machine only: never commit it, never use these values on a server.",
      `SESSION_SECRET=${randomBytes(32).toString("hex")}`,
      `NEXT_PUBLIC_SITE_URL=http://localhost:${port}`,
      "# Card payments go to the built-in sandbox page: no money moves.",
      "PAYMENTS_SANDBOX=true",
      "# The first admin account, created when the admin is first opened.",
      `ADMIN_BOOTSTRAP_EMAIL=${email}`,
      `ADMIN_BOOTSTRAP_PASSWORD=${password}`,
      "",
    ].join("\n"),
    { mode: 0o600 },
  );
  say("wrote .env.local (session secret, payment sandbox, a local admin account).");
  say(`admin sign-in: ${email}  /  ${password}`);
  say("that password is shown this once; it is also in .env.local.");
}

// 4. The server
if (args.includes("--prepare")) {
  say("ready. Start it with: npm run local");
  process.exit(0);
}
console.log(`
  Shop    http://localhost:${port}
  Admin   http://localhost:${port}/admin
  The database is in .data/pglite on this machine. Mails are printed here, not sent. Stop with Ctrl+C.
`);
const child = spawn(win ? "npx.cmd" : "npx", ["next", "dev", "-p", String(port)], { cwd: root, stdio: "inherit", shell: win });
const stop = () => child.kill("SIGINT");
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
child.on("exit", (code) => process.exit(code ?? 0));
