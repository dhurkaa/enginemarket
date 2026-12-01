/**
 * Admin authentication: scrypt password hashes, opaque session tokens (only their SHA-256 is stored),
 * HttpOnly + SameSite=Strict cookies, login throttling. Every admin page and Server Action calls
 * requireAdmin(); proxy.ts only does an early redirect and is not relied on for security.
 */
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { hashPassword, passwordProblem, verifyPassword } from "@/db/password.mjs";

export const SESSION_COOKIE = "em_admin";
const SESSION_DAYS = 7;
const LOGIN_MAX_FAILS = 5;
const LOGIN_WINDOW_MIN = 15;

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: "admin" | "staff";
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "local").trim();
}

/**
 * First-run bootstrap: when no admin exists and ADMIN_BOOTSTRAP_EMAIL / ADMIN_BOOTSTRAP_PASSWORD are set,
 * that account is created on the first login attempt. Remove the variables afterwards.
 */
async function bootstrap() {
  const email = process.env.ADMIN_BOOTSTRAP_EMAIL?.trim().toLowerCase();
  const pw = process.env.ADMIN_BOOTSTRAP_PASSWORD;
  if (!email || !pw) return;
  const db = await getDb();
  const { rows } = await db.query<{ n: number }>("select count(*)::int as n from admin_users");
  if (rows[0].n > 0) return;
  const problem = passwordProblem(pw);
  if (problem) {
    console.error(`[auth] ADMIN_BOOTSTRAP_PASSWORD rejected: ${problem}`);
    return;
  }
  await db.query("insert into admin_users (email, name, password_hash, role) values ($1, $2, $3, 'admin') on conflict (email) do nothing", [
    email,
    "Administrator",
    await hashPassword(pw),
  ]);
}

async function tooManyFails(key: string) {
  const db = await getDb();
  const { rows } = await db.query<{ n: number }>("select count(*)::int as n from rate_events where key = $1 and at > now() - make_interval(mins => $2)", [
    key,
    LOGIN_WINDOW_MIN,
  ]);
  return rows[0].n >= LOGIN_MAX_FAILS;
}

export type LoginResult = { ok: true } | { ok: false; reason: "invalid" | "throttled" };

export async function login(emailRaw: string, password: string): Promise<LoginResult> {
  await bootstrap();
  const email = emailRaw.trim().toLowerCase();
  const ip = await clientIp();
  const keys = [`login:ip:${sha(ip)}`, `login:email:${sha(email)}`];
  for (const k of keys) if (await tooManyFails(k)) return { ok: false, reason: "throttled" };
  const db = await getDb();
  const { rows } = await db.query<{ id: string; password_hash: string; disabled: boolean }>(
    "select id, password_hash, disabled from admin_users where email = $1",
    [email],
  );
  // always run one hash comparison so the timing does not reveal whether the email exists
  const stored = rows[0]?.password_hash ?? "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAA";
  const ok = (await verifyPassword(password, stored)) && rows.length === 1 && !rows[0].disabled;
  if (!ok) {
    for (const k of keys) await db.query("insert into rate_events (key) values ($1)", [k]);
    return { ok: false, reason: "invalid" };
  }
  const token = randomBytes(32).toString("base64url");
  const h = await headers();
  await db.query("insert into admin_sessions (id, user_id, expires_at, user_agent) values ($1, $2, now() + make_interval(days => $3), $4)", [
    sha(token),
    rows[0].id,
    SESSION_DAYS,
    (h.get("user-agent") ?? "").slice(0, 300),
  ]);
  await db.query("update admin_users set last_login_at = now() where id = $1", [rows[0].id]);
  await db.query("delete from admin_sessions where expires_at < now()");
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" && !process.env.ALLOW_INSECURE_COOKIES,
    sameSite: "strict",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 3600,
  });
  return { ok: true };
}

export async function currentAdmin(): Promise<AdminUser | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token || token.length < 20) return null;
  const db = await getDb();
  const { rows } = await db.query<AdminUser>(
    `select u.id, u.email, u.name, u.role from admin_sessions s join admin_users u on u.id = s.user_id
      where s.id = $1 and s.expires_at > now() and u.disabled = false`,
    [sha(token)],
  );
  return rows[0] ?? null;
}

/** For admin pages and every admin Server Action: the signed-in admin, or a redirect to the login page. */
export async function requireAdmin(): Promise<AdminUser> {
  const user = await currentAdmin();
  if (!user) redirect("/admin/login");
  return user;
}

export async function logout() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    const db = await getDb();
    await db.query("delete from admin_sessions where id = $1", [sha(token)]);
  }
  jar.delete(SESSION_COOKIE);
}
