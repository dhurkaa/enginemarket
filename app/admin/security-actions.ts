"use server";

import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { changePassword, requirePermission, requireSession, revokeSessions, stepUp, stepUpFresh } from "@/lib/auth";
import { audit, getDb } from "@/lib/db";
import { hashPassword } from "@/db/password.mjs";
import { isRole, ROLE_LABEL, type Role } from "@/lib/permissions";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const back = (path: string, params: Record<string, string>) => `${path}?${new URLSearchParams(params).toString()}`;
const safeBack = (v: string) => (/^\/admin(\/[a-z-]*)*$/.test(v) ? v : "/admin/security");

/** Password re-entry for sensitive changes (bank account, team). */
export async function stepUpAction(fd: FormData) {
  const to = safeBack(str(fd, "back"));
  const s = await requireSession();
  const ok = await stepUp(String(fd.get("password") ?? ""));
  await audit(s.user.email, ok ? "auth.step_up" : "auth.step_up_failed", "admin_user", s.user.id);
  redirect(back(to, ok ? { confirmed: "1" } : { error: "Password not correct (or too many attempts)." }));
}

export async function changePasswordAction(fd: FormData) {
  const s = await requireSession();
  const next = String(fd.get("next") ?? "");
  if (next !== String(fd.get("repeat") ?? "")) redirect(back("/admin/security", { error: "The new passwords are not the same." }));
  const problem = await changePassword(s.user.id, String(fd.get("current") ?? ""), next, s.id);
  if (problem) redirect(back("/admin/security", { error: problem }));
  await audit(s.user.email, "auth.password_changed", "admin_user", s.user.id);
  redirect(back("/admin/security", { saved: "Password changed. Your other sessions were signed out." }));
}

export async function revokeSessionAction(fd: FormData) {
  const s = await requireSession();
  const which = str(fd, "session");
  if (which === "others") await revokeSessions(s.user.id, s.id);
  else if (which && which !== s.id) await revokeSessions(s.user.id, null, which);
  await audit(s.user.email, "auth.sessions_revoked", "admin_user", s.user.id, { which: which === "others" ? "others" : "one" });
  redirect(back("/admin/security", { saved: "Signed out." }));
}

// --- Team ---------------------------------------------------------------------------------------------------

async function ownersLeft(excluding: string): Promise<number> {
  const db = await getDb();
  return (await db.query<{ n: number }>("select count(*)::int as n from admin_users where role = 'owner' and disabled = false and id <> $1", [excluding])).rows[0].n;
}

async function requireTeamManager() {
  const user = await requirePermission("users.manage");
  const s = await requireSession();
  if (!stepUpFresh(s)) redirect(back("/admin/team", { error: "Confirm your password first, then repeat the change." }));
  return user;
}

export type CreateUserState = { error?: string; created?: { email: string; password: string } } | undefined;

/** Creates a team account with a generated first password, returned to this form only (never in a URL). */
export async function createUserAction(_prev: CreateUserState, fd: FormData): Promise<CreateUserState> {
  const actor = await requireTeamManager();
  const email = str(fd, "email").toLowerCase();
  const name = str(fd, "name").slice(0, 120);
  const role = str(fd, "role");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Enter a valid email address." };
  if (!isRole(role)) return { error: "Choose a role." };
  const password = `${randomBytes(12).toString("base64url")}7a`;
  const db = await getDb();
  const ins = await db.query<{ id: string }>("insert into admin_users (email, name, password_hash, role) values ($1, $2, $3, $4) on conflict (email) do nothing returning id", [
    email,
    name || email.split("@")[0],
    await hashPassword(password),
    role,
  ]);
  if (!ins.rows.length) return { error: "An account with that email already exists." };
  await audit(actor.email, "team.user_created", "admin_user", ins.rows[0].id, { email, role });
  return { created: { email, password } };
}

export async function updateUserAction(fd: FormData) {
  const actor = await requireTeamManager();
  const id = str(fd, "id");
  const op = str(fd, "op");
  const db = await getDb();
  const target = (await db.query<{ id: string; email: string; role: Role; disabled: boolean }>("select id, email, role, disabled from admin_users where id = $1", [id])).rows[0];
  if (!target) redirect(back("/admin/team", { error: "That account no longer exists." }));
  const losesOwner = target.role === "owner" && (op === "disable" || (op === "role" && str(fd, "role") !== "owner"));
  if (losesOwner && (await ownersLeft(target.id)) === 0) redirect(back("/admin/team", { error: "Keep at least one active owner." }));

  if (op === "role") {
    const role = str(fd, "role");
    if (!isRole(role)) redirect(back("/admin/team", { error: "Choose a role." }));
    await db.query("update admin_users set role = $2 where id = $1", [id, role]);
    await revokeSessions(id);
    await audit(actor.email, "team.role_changed", "admin_user", id, { from: target.role, to: role });
    redirect(back("/admin/team", { saved: `${target.email} is now ${ROLE_LABEL[role as Role]}. Their sessions were ended.` }));
  }
  if (op === "disable" || op === "enable") {
    if (target.id === actor.id) redirect(back("/admin/team", { error: "You cannot disable your own account." }));
    await db.query("update admin_users set disabled = $2 where id = $1", [id, op === "disable"]);
    if (op === "disable") await revokeSessions(id);
    await audit(actor.email, `team.user_${op}d`, "admin_user", id);
    redirect(back("/admin/team", { saved: `${target.email} ${op === "disable" ? "disabled and signed out" : "enabled"}.` }));
  }
  if (op === "reset_mfa") {
    await db.query("update admin_users set totp_secret_enc = null, totp_enabled_at = null, totp_last_step = null, recovery_codes = '[]' where id = $1", [id]);
    await revokeSessions(id);
    await audit(actor.email, "team.mfa_reset", "admin_user", id);
    redirect(back("/admin/team", { saved: `Two-factor sign-in reset for ${target.email}. They set it up again at their next sign-in.` }));
  }
  if (op === "signout") {
    await revokeSessions(id);
    await audit(actor.email, "team.sessions_revoked", "admin_user", id);
    redirect(back("/admin/team", { saved: `${target.email} signed out everywhere.` }));
  }
  redirect(back("/admin/team", { error: "Unknown action." }));
}
