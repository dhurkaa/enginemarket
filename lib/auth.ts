import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { audit, getDb } from "@/lib/db";
import { hashPassword, passwordProblem, verifyPassword } from "@/db/password.mjs";
import { mfaRequired, secureCookies } from "@/lib/env";
import { clientIpFrom, hashIp } from "@/lib/net";
import { can, type Permission, type Role } from "@/lib/permissions";
import { seal, unseal } from "@/lib/seal";
import { hashRecoveryCode, newRecoveryCodes, newTotpSecret, otpauthUri, verifyTotp } from "@/lib/totp";
import { site } from "@/config/site";

export const SESSION_COOKIE = "em_admin";
/** A session ends 3 days after sign-in, or after 8 hours without use, whichever comes first. */
const SESSION_HOURS = 72;
const IDLE_MINUTES = 8 * 60;
const TOUCH_EVERY_MS = 5 * 60_000;
/** Re-entering the password unlocks sensitive changes (bank account, team) for this long. */
export const STEP_UP_MINUTES = 10;
const LOGIN_MAX_FAILS = 5;
const LOGIN_WINDOW_MIN = 15;

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export interface AdminSession {
  id: string;
  user: AdminUser;
  mfaEnabled: boolean;
  /** What still stands between this session and the admin: a code, or setting up two-factor sign-in. */
  needs: "mfa" | "enroll" | null;
  stepUpAt: string | null;
  createdAt: string;
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export async function clientIp(): Promise<string> {
  return clientIpFrom(await headers());
}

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
  await db.query("insert into admin_users (email, name, password_hash, role) values ($1, $2, $3, 'owner') on conflict (email) do nothing", [
    email,
    "Owner",
    await hashPassword(pw),
  ]);
}

async function tooMany(key: string, max = LOGIN_MAX_FAILS) {
  const db = await getDb();
  const { rows } = await db.query<{ n: number }>("select count(*)::int as n from rate_events where key = $1 and at > now() - make_interval(mins => $2)", [key, LOGIN_WINDOW_MIN]);
  return rows[0].n >= max;
}
async function strike(key: string) {
  const db = await getDb();
  await db.query("insert into rate_events (key) values ($1)", [key]);
}

/**
 * Sign-in history, kept in the audit log: who got in and how, who was refused and why. Never the password or
 * the address typed for an account that does not exist (people type passwords into the wrong field). The
 * network address is stored only as its keyed hash, which the retention job removes after RETENTION_IP_DAYS.
 */
async function authEvent(action: string, user: { id: string; email: string } | null, data: Record<string, unknown> = {}) {
  await audit(user?.email ?? "unknown", `auth.${action}`, "admin_user", user?.id ?? null, { ...data, ipHash: hashIp(await clientIp()) });
}

export interface AuthEvent {
  id: number;
  /** Who did it: the account itself, an owner changing someone else, or "unknown" for a stranger. */
  actor: string;
  /** The account it happened to, when there is one. */
  account: string | null;
  action: string;
  data: Record<string, unknown>;
  at: string;
}

/** Recent sign-in history: one account’s, or (userId null) every account’s including refused strangers. */
export async function listAuthEvents(userId: string | null, limit = 20): Promise<AuthEvent[]> {
  const db = await getDb();
  const { rows } = await db.query<{ id: number; actor: string; account: string | null; action: string; data: Record<string, unknown>; at: Date | string }>(
    `select a.id, a.actor, u.email as account, a.action, a.data, a.at
       from audit_log a left join admin_users u on u.id::text = a.entity_id
      where a.entity = 'admin_user' and (a.action like 'auth.%' or a.action like 'team.%') and ($1::text is null or a.entity_id = $1)
      order by a.id desc limit $2`,
    [userId, limit],
  );
  return rows.map((r) => ({ ...r, at: new Date(r.at).toISOString() }));
}

const cookieOptions = () => ({
  httpOnly: true,
  secure: secureCookies(),
  sameSite: "strict" as const,
  path: "/",
  maxAge: SESSION_HOURS * 3600,
});

export type LoginResult = { ok: true; next: "/admin" | "/admin/login/mfa" | "/admin/login/enroll" } | { ok: false; reason: "invalid" | "throttled" };

export async function login(emailRaw: string, password: string): Promise<LoginResult> {
  await bootstrap();
  const email = emailRaw.trim().toLowerCase();
  const ip = await clientIp();
  const keys = [`login:ip:${hashIp(ip)}`, `login:email:${sha(email)}`];
  for (const k of keys) if (await tooMany(k)) return { ok: false, reason: "throttled" };
  const db = await getDb();
  const { rows } = await db.query<{ id: string; email: string; password_hash: string; disabled: boolean; totp_enabled_at: string | null }>(
    "select id, email, password_hash, disabled, totp_enabled_at from admin_users where email = $1",
    [email],
  );
  // Compare against a dummy hash for unknown emails, so timing does not reveal which addresses exist.
  const stored = rows[0]?.password_hash ?? "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAA";
  const ok = (await verifyPassword(password, stored)) && rows.length === 1 && !rows[0].disabled;
  if (!ok) {
    for (const k of keys) await strike(k);
    // At most LOGIN_MAX_FAILS of these per address and per account in a window: the throttle above bounds them.
    await authEvent("sign_in_failed", rows[0] ?? null, { reason: rows.length === 0 ? "unknown_account" : rows[0].disabled ? "disabled" : "password" });
    return { ok: false, reason: "invalid" };
  }
  const token = randomBytes(32).toString("base64url");
  const h = await headers();
  await db.query("insert into admin_sessions (id, user_id, expires_at, user_agent, ip_hash, mfa_ok) values ($1, $2, now() + make_interval(hours => $3), $4, $5, false)", [
    sha(token),
    rows[0].id,
    SESSION_HOURS,
    (h.get("user-agent") ?? "").slice(0, 300),
    hashIp(ip),
  ]);
  await db.query("update admin_users set last_login_at = now() where id = $1", [rows[0].id]);
  await db.query("delete from admin_sessions where expires_at < now() or last_seen_at < now() - make_interval(mins => $1)", [IDLE_MINUTES]);
  (await cookies()).set(SESSION_COOKIE, token, cookieOptions());
  const next = rows[0].totp_enabled_at ? "/admin/login/mfa" : mfaRequired() ? "/admin/login/enroll" : "/admin";
  if (next === "/admin") await authEvent("sign_in", rows[0], { method: "password" });
  else await authEvent("password_accepted", rows[0], { next: next === "/admin/login/mfa" ? "code" : "enrolment" });
  return { ok: true, next };
}

async function sessionToken(): Promise<string | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token && token.length >= 20 && token.length <= 100 ? token : null;
}

export async function currentSession(): Promise<AdminSession | null> {
  const token = await sessionToken();
  if (!token) return null;
  const db = await getDb();
  const { rows } = await db.query<{
    sid: string;
    id: string;
    email: string;
    name: string;
    role: Role;
    mfa_ok: boolean;
    totp_enabled_at: Date | string | null;
    step_up_at: Date | string | null;
    last_seen_at: Date | string;
    created_at: Date | string;
  }>(
    `select s.id as sid, u.id, u.email, u.name, u.role, s.mfa_ok, u.totp_enabled_at, s.step_up_at, s.last_seen_at, s.created_at
       from admin_sessions s join admin_users u on u.id = s.user_id
      where s.id = $1 and s.expires_at > now() and u.disabled = false`,
    [sha(token)],
  );
  const r = rows[0];
  if (!r) return null;
  const seen = new Date(r.last_seen_at).getTime();
  if (Date.now() - seen > IDLE_MINUTES * 60_000) {
    await db.query("delete from admin_sessions where id = $1", [r.sid]);
    return null;
  }
  if (Date.now() - seen > TOUCH_EVERY_MS) await db.query("update admin_sessions set last_seen_at = now() where id = $1", [r.sid]);
  const mfaEnabled = r.totp_enabled_at != null;
  const needs = mfaEnabled ? (r.mfa_ok ? null : "mfa") : mfaRequired() ? "enroll" : null;
  const iso = (v: Date | string | null) => (v == null ? null : new Date(v).toISOString());
  return {
    id: r.sid,
    user: { id: r.id, email: r.email, name: r.name, role: r.role },
    mfaEnabled,
    needs,
    stepUpAt: iso(r.step_up_at),
    createdAt: iso(r.created_at)!,
  };
}

/** The signed-in admin, only once every sign-in step (including two-factor) is complete. */
export async function currentAdmin(): Promise<AdminUser | null> {
  const s = await currentSession();
  return s && !s.needs ? s.user : null;
}

export async function requireSession(): Promise<AdminSession> {
  const s = await currentSession();
  if (!s) redirect("/admin/login");
  if (s.needs === "mfa") redirect("/admin/login/mfa");
  if (s.needs === "enroll") redirect("/admin/login/enroll");
  return s;
}

export async function requireAdmin(): Promise<AdminUser> {
  return (await requireSession()).user;
}

/** Every admin page and server action calls this. Hiding a link is never the protection. */
export async function requirePermission(permission: Permission): Promise<AdminUser> {
  const user = await requireAdmin();
  if (!can(user.role, permission)) redirect(`/admin?denied=${encodeURIComponent(permission)}`);
  return user;
}

export async function logout() {
  const token = await sessionToken();
  if (token) {
    const db = await getDb();
    const gone = await db.query<{ id: string; email: string }>("delete from admin_sessions s using admin_users u where s.id = $1 and u.id = s.user_id returning u.id, u.email", [
      sha(token),
    ]);
    if (gone.rows[0]) await authEvent("sign_out", gone.rows[0]);
  }
  (await cookies()).delete(SESSION_COOKIE);
}

// --- Two-factor sign-in -------------------------------------------------------------------------------------

export type CodeResult = { ok: true } | { ok: false; reason: "invalid" | "throttled" | "no_session" };

/** Second step of sign-in: a code from the authenticator app, or one unused recovery code. */
export async function verifySecondFactor(code: string): Promise<CodeResult> {
  const s = await currentSession();
  if (!s || s.needs !== "mfa") return { ok: false, reason: "no_session" };
  const key = `mfa:${s.user.id}`;
  if (await tooMany(key)) return { ok: false, reason: "throttled" };
  const db = await getDb();
  const u = (
    await db.query<{ totp_secret_enc: string; totp_last_step: string | number | null; recovery_codes: string[] }>(
      "select totp_secret_enc, totp_last_step, recovery_codes from admin_users where id = $1",
      [s.user.id],
    )
  ).rows[0];
  const clean = code.trim();
  if (/^\d{3}\s?\d{3}$/.test(clean)) {
    const step = verifyTotp(unseal(u.totp_secret_enc, "totp"), clean, u.totp_last_step == null ? null : Number(u.totp_last_step));
    if (step != null) {
      await db.query("update admin_users set totp_last_step = $2 where id = $1", [s.user.id, step]);
      await db.query("update admin_sessions set mfa_ok = true, last_seen_at = now() where id = $1", [s.id]);
      await authEvent("sign_in", s.user, { method: "code" });
      return { ok: true };
    }
  } else {
    const h = hashRecoveryCode(clean);
    const codes = u.recovery_codes ?? [];
    if (codes.includes(h)) {
      await db.query("update admin_users set recovery_codes = $2 where id = $1", [s.user.id, JSON.stringify(codes.filter((c) => c !== h))]);
      await db.query("update admin_sessions set mfa_ok = true, last_seen_at = now() where id = $1", [s.id]);
      await authEvent("sign_in", s.user, { method: "recovery_code", codesLeft: codes.length - 1 });
      return { ok: true };
    }
  }
  await strike(key);
  await authEvent("second_factor_failed", s.user);
  return { ok: false, reason: "invalid" };
}

/** Starts (or restarts) enrolment: a new secret that only becomes active once a code from it is confirmed. */
export async function beginEnrollment(): Promise<{ secret: string; uri: string } | null> {
  const s = await currentSession();
  if (!s || s.mfaEnabled) return null;
  const secret = newTotpSecret();
  const db = await getDb();
  await db.query("update admin_users set totp_secret_enc = $2, totp_enabled_at = null, totp_last_step = null where id = $1", [s.user.id, seal(secret, "totp")]);
  return { secret, uri: otpauthUri(secret, s.user.email, site.name) };
}

export async function pendingEnrollment(): Promise<{ secret: string; uri: string } | null> {
  const s = await currentSession();
  if (!s || s.mfaEnabled) return null;
  const db = await getDb();
  const enc = (await db.query<{ totp_secret_enc: string | null }>("select totp_secret_enc from admin_users where id = $1", [s.user.id])).rows[0]?.totp_secret_enc;
  if (!enc) return null;
  const secret = unseal(enc, "totp");
  return { secret, uri: otpauthUri(secret, s.user.email, site.name) };
}

/** Confirms enrolment with a first code. Returns the recovery codes, shown once; signs out other sessions. */
export async function confirmEnrollment(code: string): Promise<{ ok: true; recovery: string[] } | { ok: false; reason: "invalid" | "throttled" | "no_session" }> {
  const s = await currentSession();
  if (!s || s.mfaEnabled) return { ok: false, reason: "no_session" };
  const key = `mfa:${s.user.id}`;
  if (await tooMany(key)) return { ok: false, reason: "throttled" };
  const pending = await pendingEnrollment();
  if (!pending) return { ok: false, reason: "no_session" };
  const step = verifyTotp(pending.secret, code, null);
  if (step == null) {
    await strike(key);
    return { ok: false, reason: "invalid" };
  }
  const { codes, hashes } = newRecoveryCodes();
  const db = await getDb();
  await db.query("update admin_users set totp_enabled_at = now(), totp_last_step = $2, recovery_codes = $3 where id = $1", [s.user.id, step, JSON.stringify(hashes)]);
  await db.query("update admin_sessions set mfa_ok = true where id = $1", [s.id]);
  await db.query("delete from admin_sessions where user_id = $1 and id <> $2", [s.user.id, s.id]);
  await authEvent("two_factor_enabled", s.user);
  return { ok: true, recovery: codes };
}

// --- Step-up, sessions, passwords ---------------------------------------------------------------------------

export const stepUpFresh = (s: Pick<AdminSession, "stepUpAt">) => s.stepUpAt != null && Date.now() - new Date(s.stepUpAt).getTime() < STEP_UP_MINUTES * 60_000;

/** Re-enter the password before a sensitive change. Throttled like sign-in. */
export async function stepUp(password: string): Promise<boolean> {
  const s = await currentSession();
  if (!s || s.needs) return false;
  const key = `stepup:${s.user.id}`;
  if (await tooMany(key)) return false;
  const db = await getDb();
  const hash = (await db.query<{ password_hash: string }>("select password_hash from admin_users where id = $1", [s.user.id])).rows[0]?.password_hash;
  if (!hash || !(await verifyPassword(password, hash))) {
    await strike(key);
    return false;
  }
  await db.query("update admin_sessions set step_up_at = now() where id = $1", [s.id]);
  return true;
}

export interface SessionInfo {
  id: string;
  current: boolean;
  userAgent: string;
  createdAt: string;
  lastSeenAt: string;
}

export async function listSessions(userId: string, currentId: string): Promise<SessionInfo[]> {
  const db = await getDb();
  const { rows } = await db.query<{ id: string; user_agent: string | null; created_at: Date | string; last_seen_at: Date | string }>(
    "select id, user_agent, created_at, last_seen_at from admin_sessions where user_id = $1 and expires_at > now() order by last_seen_at desc",
    [userId],
  );
  return rows.map((r) => ({
    id: r.id,
    current: r.id === currentId,
    userAgent: r.user_agent ?? "",
    createdAt: new Date(r.created_at).toISOString(),
    lastSeenAt: new Date(r.last_seen_at).toISOString(),
  }));
}

/** Ends sessions of a user: all of them, or all but one. Used on password, role and two-factor changes. */
export async function revokeSessions(userId: string, keep: string | null = null, only: string | null = null) {
  const db = await getDb();
  if (only) await db.query("delete from admin_sessions where user_id = $1 and id = $2", [userId, only]);
  else if (keep) await db.query("delete from admin_sessions where user_id = $1 and id <> $2", [userId, keep]);
  else await db.query("delete from admin_sessions where user_id = $1", [userId]);
}

export async function changePassword(userId: string, current: string, next: string, keepSession: string): Promise<string | null> {
  const db = await getDb();
  const hash = (await db.query<{ password_hash: string }>("select password_hash from admin_users where id = $1", [userId])).rows[0]?.password_hash;
  if (!hash || !(await verifyPassword(current, hash))) return "The current password is not correct.";
  const problem = passwordProblem(next);
  if (problem) return problem;
  await db.query("update admin_users set password_hash = $2, password_changed_at = now() where id = $1", [userId, await hashPassword(next)]);
  await revokeSessions(userId, keepSession);
  return null;
}
