// Runs the project's checks and writes what really happened to docs/TEST_REPORT.md:  npm run test:report
//
// Every number in the report comes from a run this script started itself: the exit code of each command, the
// test counts from the runners' own machine-readable output, the time each took. Nothing is typed in by hand
// and a failure is written down as a failure. The script exits with 1 if anything failed, after writing the
// report.
//
//   npm run test:report                 format, lint, types, messages, unit + integration tests, browser tests
//   npm run test:report -- --lighthouse also the Lighthouse budgets (needs the build the browser tests made)
//   npm run test:report -- --no-e2e     without the browser tests (about five minutes shorter)
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = new Set(process.argv.slice(2));
const win = process.platform === "win32";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "em-report-"));
const started = new Date();

function run(label, cmd, argv, env = {}) {
  const t0 = Date.now();
  process.stdout.write(`[report] ${label}… `);
  // On Windows npm and npx are command files; node is a program.
  // They need a shell there, which takes one command line: arguments with a space in them are quoted.
  const exe = win && (cmd === "npm" || cmd === "npx") ? `${cmd}.cmd` : cmd;
  const options = { cwd: root, env: { ...process.env, ...env }, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 };
  const r = win ? spawnSync([exe, ...argv].map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(" "), { ...options, shell: true }) : spawnSync(exe, argv, options);
  const seconds = Math.round((Date.now() - t0) / 100) / 10;
  const ok = r.status === 0;
  console.log(`${ok ? "passed" : `FAILED (exit ${r.status})`} in ${seconds} s`);
  // The report shows the command without this run's temporary folder.
  const shown = `${cmd} ${argv.join(" ")}`.split(tmp).join("<tmp>");
  return { label, command: shown, ok, exit: r.status, seconds, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}
const git = (argv) => spawnSync("git", argv, { cwd: root, encoding: "utf8" }).stdout?.trim() ?? "";
const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};
const rel = (file) => path.relative(root, file).replace(/\\/g, "/");
const lastLine = (text) =>
  text
    .split(/\r?\n/)
    .map((l) => l.replace(/\u001b\[[0-9;]*m/g, "").trim())
    .filter((l) => l && !l.startsWith("npm notice"))
    .pop() ?? "";

const gates = [];
gates.push(run("format", "npx", ["prettier", "--check", "."]));
gates.push(run("messages", "node", ["scripts/messages-check.mjs"]));
gates.push(run("lint", "npx", ["eslint"]));
gates.push(run("typecheck", "npm", ["run", "typecheck"]));

// --- Unit and integration tests (Vitest) -----------------------------------------------------------------------
const vitestFile = path.join(tmp, "vitest.json");
const vitest = run("unit and integration tests", "npx", ["vitest", "run", "--reporter=json", `--outputFile=${vitestFile}`]);
gates.push(vitest);
const v = readJson(vitestFile);
const vitestFiles = (v?.testResults ?? [])
  .map((f) => ({
    file: rel(f.name),
    passed: f.assertionResults.filter((a) => a.status === "passed").length,
    failed: f.assertionResults.filter((a) => a.status === "failed").map((a) => a.fullName),
    skipped: f.assertionResults.filter((a) => a.status !== "passed" && a.status !== "failed").length,
    seconds: Math.round(((f.endTime ?? 0) - (f.startTime ?? 0)) / 100) / 10,
  }))
  .sort((a, b) => a.file.localeCompare(b.file));

// --- Browser tests (Playwright) ----------------------------------------------------------------------------------
let e2e = null;
let pwFiles = [];
let pwStats = null;
if (!args.has("--no-e2e")) {
  const pwFile = path.join(tmp, "playwright.json");
  e2e = run("browser tests", "npx", ["playwright", "test", "--reporter=json"], { PLAYWRIGHT_JSON_OUTPUT_FILE: pwFile, PLAYWRIGHT_JSON_OUTPUT_NAME: pwFile });
  gates.push(e2e);
  const p = readJson(pwFile);
  pwStats = p?.stats ?? null;
  const walk = (suite, file, acc) => {
    for (const s of suite.specs ?? []) {
      const t = s.tests?.[0];
      const status = t?.status ?? "unknown";
      const ms = (t?.results ?? []).reduce((sum, r) => sum + (r.duration ?? 0), 0);
      acc.push({ title: [...(suite.titlePath ?? []), s.title].filter(Boolean).join(" › ") || s.title, status, ms, retries: Math.max(0, (t?.results?.length ?? 1) - 1) });
    }
    for (const child of suite.suites ?? []) walk({ ...child, titlePath: [...(suite.titlePath ?? []), child.title] }, file, acc);
  };
  pwFiles = (p?.suites ?? [])
    .map((s) => {
      const tests = [];
      walk({ ...s, titlePath: [] }, s.file, tests);
      return {
        file: `tests/${s.file}`.replace(/\\/g, "/"),
        passed: tests.filter((t) => t.status === "expected").length,
        failed: tests.filter((t) => t.status === "unexpected").map((t) => t.title),
        flaky: tests.filter((t) => t.status === "flaky").map((t) => t.title),
        skipped: tests.filter((t) => t.status === "skipped").length,
        seconds: Math.round(tests.reduce((sum, t) => sum + t.ms, 0) / 100) / 10,
      };
    })
    .sort((a, b) => a.file.localeCompare(b.file));
}

// --- Lighthouse (optional) -----------------------------------------------------------------------------------------
let lighthouse = null;
if (args.has("--lighthouse")) {
  const lh = run("Lighthouse budgets", "node", ["scripts/lighthouse.mjs"]);
  gates.push(lh);
  lighthouse = { ok: lh.ok, summary: readJson(path.join(root, "test-results", "lighthouse", "summary.json")), budgets: readJson(path.join(root, "lighthouse-budgets.json")) };
}

// --- The report ----------------------------------------------------------------------------------------------------
const sum = (xs, f) => xs.reduce((s, x) => s + f(x), 0);
const database = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL ? "PostgreSQL (from the environment)" : "embedded PGlite, in memory";
// The report itself is left out: it is rewritten by every run.
const dirty = git(["status", "--porcelain", "--", ".", ":!docs/TEST_REPORT.md"]) !== "";
const lines = [];
const out = (s = "") => lines.push(s);

out("# Test report");
out();
out("Generated by `npm run test:report` (scripts/test-report.mjs). Every figure below comes from a run that the");
out("script started itself; nothing here is written by hand. Run the command again to replace this file.");
out();
out("| | |");
out("|---|---|");
out(`| When | ${started.toISOString().replace("T", " ").slice(0, 16)} UTC |`);
out(`| Commit | \`${git(["rev-parse", "--short", "HEAD"])}\` on \`${git(["rev-parse", "--abbrev-ref", "HEAD"])}\`${dirty ? ", **with uncommitted changes**" : ""} |`);
out(`| Machine | ${os.type()} ${os.release()}, Node ${process.versions.node} |`);
out(`| Database | ${database} |`);
out(`| Result | ${gates.every((g) => g.ok) ? "**everything passed**" : `**${gates.filter((g) => !g.ok).length} of ${gates.length} checks failed**`} |`);
out();
out("## Checks");
out();
out("| Check | Command | Result | Time |");
out("|---|---|---|---|");
for (const g of gates) {
  let result = g.ok ? "passed" : `**failed** (exit ${g.exit})`;
  if (g === vitest && v)
    result += `: ${v.numPassedTests} passed, ${v.numFailedTests} failed, ${v.numPendingTests + (v.numTodoTests ?? 0)} skipped, in ${v.numTotalTestSuites ? vitestFiles.length : 0} files`;
  if (g === e2e && pwStats) result += `: ${pwStats.expected} passed, ${pwStats.unexpected} failed, ${pwStats.flaky} flaky, ${pwStats.skipped} skipped`;
  if (g.label === "messages") result += `: ${lastLine(g.out)}`;
  out(`| ${g.label} | \`${g.command.replace(/\|/g, "\\|")}\` | ${result} | ${g.seconds} s |`);
}
out();

const table = (title, files, extra) => {
  out(`## ${title}`);
  out();
  out(`| File | Passed | Failed | ${extra ? "Flaky | " : ""}Skipped | Time |`);
  out(`|---|---|---|${extra ? "---|" : ""}---|---|`);
  for (const f of files) out(`| \`${f.file}\` | ${f.passed} | ${f.failed.length} | ${extra ? `${f.flaky.length} | ` : ""}${f.skipped} | ${f.seconds} s |`);
  out(
    `| **Total** | **${sum(files, (f) => f.passed)}** | **${sum(files, (f) => f.failed.length)}** | ${extra ? `**${sum(files, (f) => f.flaky.length)}** | ` : ""}**${sum(files, (f) => f.skipped)}** | ${Math.round(sum(files, (f) => f.seconds) * 10) / 10} s |`,
  );
  out();
  const failed = files.flatMap((f) => f.failed.map((t) => `- \`${f.file}\`: ${t}`));
  if (failed.length) {
    out("Failed:");
    out();
    for (const l of failed) out(l);
    out();
  }
  if (extra) {
    const flaky = files.flatMap((f) => f.flaky.map((t) => `- \`${f.file}\`: ${t}`));
    if (flaky.length) {
      out("Passed only on a retry:");
      out();
      for (const l of flaky) out(l);
      out();
    }
  }
};
if (vitestFiles.length) table("Unit and integration tests, by file", vitestFiles, false);
else out("## Unit and integration tests\n\nThe runner produced no result file; see the check above.\n");
if (e2e) {
  if (pwFiles.length) table("Browser tests, by file", pwFiles, true);
  else out("## Browser tests\n\nThe runner produced no result file; see the check above.\n");
} else {
  out("## Browser tests\n\nNot run (`--no-e2e`).\n");
}

if (lighthouse) {
  out("## Lighthouse budgets");
  out();
  const rows = lighthouse.summary?.rows ?? [];
  if (!rows.length) out("No measurements were written; see the check above.");
  else {
    out(
      `Lighthouse ${String(lighthouse.summary.lighthouse ?? "").split("@")[1] ?? ""}, mobile emulation, median of ${lighthouse.summary.runs} runs. ${lighthouse.ok ? "Every page is within its budget." : "**At least one budget was missed.**"}`,
    );
    out();
    out("| Page | Performance | Accessibility | Best practices | SEO | LCP | TBT | CLS | Transfer |");
    out("|---|---|---|---|---|---|---|---|---|");
    const pct = (x) => Math.round(x * 100);
    for (const r of rows)
      out(
        `| ${r.name} | ${pct(r.performance)} | ${pct(r.accessibility)} | ${pct(r["best-practices"])} | ${pct(r.seo)} | ${Math.round(r.lcp)} ms | ${Math.round(r.tbt)} ms | ${r.cls.toFixed(3)} | ${Math.round(r.bytes / 1024)} KB |`,
      );
    // A budget switched off (null) for a page: its figure is shown but was not judged.
    const off = Object.entries(lighthouse.budgets?.pages ?? {}).flatMap(([name, page]) =>
      Object.entries(page)
        .filter(([, v]) => v === null)
        .map(([k]) => `${name} (${k})`),
    );
    if (off.length) {
      out();
      out(`No budget is set for: ${off.join(", ")}. That figure is shown, not judged; the reason is in \`lighthouse-budgets.json\` or the README.`);
    }
  }
  out();
} else {
  out("## Lighthouse budgets\n\nNot run in this report (`npm run test:report -- --lighthouse` includes them; `npm run lighthouse` runs them alone).\n");
}

out("## What this report does not cover");
out();
out(
  `- **The database it ran on.** ${database === "embedded PGlite, in memory" ? "This run used the embedded database, which runs one write at a time. The tests that prove behaviour under real concurrency (stock races, invoice numbering, the migration lock) only mean something on PostgreSQL: run this with `TEST_DATABASE_URL` set, as CI does." : "This run used PostgreSQL."}`,
);
out("- **Outside services.** No real payment provider, mail provider, storage bucket or statistics service is contacted by any test.");
out("- **Other browsers.** The browser tests run in Chrome (Chromium) only.");
out("- **People.** No test replaces reading the Slovak, Czech and German texts, the legal texts or a sample invoice.");
out();

const file = path.join(root, "docs", "TEST_REPORT.md");
fs.writeFileSync(file, lines.join("\n"));
// Laid out like the rest of the repository, so that the format check passes on a freshly written report.
if (win) spawnSync(`npx.cmd prettier --write "${file}"`, { cwd: root, shell: true, stdio: "ignore" });
else spawnSync("npx", ["prettier", "--write", file], { cwd: root, stdio: "ignore" });
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`[report] written to ${rel(file)}`);
if (!gates.every((g) => g.ok)) process.exitCode = 1;
