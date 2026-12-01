/**
 * Database CLI.
 *
 *   npm run db:setup                          migrate, then load the seed inventory into an empty database
 *   npm run db:migrate                        apply pending migrations only
 *   npm run db:seed                           insert seed listings that do not exist yet (never overwrites)
 *   npm run admin:create -- you@company.eu    create or reset an admin; the password is read from
 *                                             ADMIN_PASSWORD, or a strong one is generated and printed once
 *
 * Uses DATABASE_URL when set (production PostgreSQL), otherwise the local PGlite database in PGLITE_DIR
 * (default .data/pglite). Stop `npm run dev` first when using the local database: one process at a time.
 */
import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createDb, migrate, seed } from "../db/runtime.mjs";
import { hashPassword, passwordProblem } from "../db/password.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [cmd, arg] = process.argv.slice(2);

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
    const email = String(arg ?? "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Usage: npm run admin:create -- you@company.eu");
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
      `insert into admin_users (email, name, password_hash, role) values ($1, $2, $3, 'admin')
       on conflict (email) do update set password_hash = excluded.password_hash, disabled = false`,
      [email, email.split("@")[0], await hashPassword(pw)],
    );
    await db.query("delete from admin_sessions where user_id = (select id from admin_users where email = $1)", [email]);
    console.log(`[db] admin ${email} is ready on ${where}.`);
    if (generated) console.log(`[db] generated password (shown once, store it in your password manager): ${pw}`);
  }
  if (!["setup", "migrate", "seed", "admin"].includes(cmd)) {
    console.log("Commands: setup | migrate | seed | admin <email>");
    process.exitCode = 1;
  }
} catch (err) {
  console.error(`[db] ${err.message}`);
  process.exitCode = 1;
} finally {
  await db.close();
}
