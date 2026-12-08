import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createDb, migrate, seed } from "../db/runtime.mjs";
import { hashPassword, passwordProblem } from "../db/password.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [cmd, arg, ...rest] = process.argv.slice(2);
const flag = (name) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};
const ROLES = ["owner", "admin", "sales", "warehouse", "finance", "staff"];

const db = await createDb({ pgliteDir: process.env.PGLITE_DIR ?? path.join(root, ".data", "pglite") });
const where = process.env.DATABASE_URL ? "PostgreSQL (DATABASE_URL)" : `PGlite (${process.env.PGLITE_DIR ?? ".data/pglite"})`;
try {
  if (cmd === "setup" || cmd === "migrate") {
    const done = await migrate(db, root);
    console.log(`[db] ${where}: ${done.length ? `applied ${done.join(", ")}` : "schema up to date"}`);
  }
  if (cmd === "setup" || cmd === "seed") {
    const n = await seed(db, root);
    console.log(`[db] seed: ${n} listing(s) inserted`);
  }
  if (cmd === "admin") {
    const email = String(arg ?? "")
      .trim()
      .toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Usage: npm run admin:create -- you@company.eu [--role owner|admin|sales|warehouse|finance|staff]");
    const role = flag("role") ?? "owner";
    if (!ROLES.includes(role)) throw new Error(`--role must be one of ${ROLES.join(", ")}`);
    await migrate(db, root);
    let pw = process.env.ADMIN_PASSWORD;
    let generated = false;
    if (!pw) {
      pw = randomBytes(15).toString("base64url") + "7a";
      generated = true;
    }
    const problem = passwordProblem(pw);
    if (problem) throw new Error(`ADMIN_PASSWORD: ${problem}`);
    await db.query(
      `insert into admin_users (email, name, password_hash, role) values ($1, $2, $3, $4)
       on conflict (email) do update set password_hash = excluded.password_hash, disabled = false, password_changed_at = now()`,
      [email, email.split("@")[0], await hashPassword(pw), role],
    );
    await db.query("delete from admin_sessions where user_id = (select id from admin_users where email = $1)", [email]);
    console.log(`[db] admin ${email} is ready on ${where}.`);
    if (generated) console.log(`[db] generated password (shown once, store it in your password manager): ${pw}`);
  }
  if (cmd === "reset-mfa") {
    const email = String(arg ?? "")
      .trim()
      .toLowerCase();
    const r = await db.query("update admin_users set totp_secret_enc = null, totp_enabled_at = null, totp_last_step = null, recovery_codes = '[]' where email = $1 returning id", [
      email,
    ]);
    if (!r.rows.length) throw new Error(`No admin account ${email}`);
    await db.query("delete from admin_sessions where user_id = $1", [r.rows[0].id]);
    console.log(`[db] two-factor sign-in reset for ${email}; they set it up again at the next sign-in.`);
  }
  if (!["setup", "migrate", "seed", "admin", "reset-mfa"].includes(cmd)) {
    console.log("Commands: setup | migrate | seed | admin <email> [--role owner] | reset-mfa <email>");
    process.exitCode = 1;
  }
} catch (err) {
  console.error(`[db] ${err.message}`);
  process.exitCode = 1;
} finally {
  await db.close();
}
