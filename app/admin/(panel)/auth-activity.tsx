import type { AuthEvent } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { ROLE_LABEL, type Role } from "@/lib/permissions";

const REFUSED: Record<string, string> = { password: "wrong password", disabled: "account is disabled", unknown_account: "no such account" };
const role = (v: unknown) => ROLE_LABEL[v as Role] ?? String(v ?? "");

/** One line of plain language per recorded event; anything unknown is shown by its code rather than hidden. */
export function describeAuthEvent(e: Pick<AuthEvent, "action" | "data">): { text: string; bad?: boolean } {
  const d = e.data ?? {};
  switch (e.action) {
    case "auth.sign_in":
      return {
        text:
          d.method === "code"
            ? "Signed in with password and code"
            : d.method === "recovery_code"
              ? `Signed in with a recovery code (${Number(d.codesLeft ?? 0)} left)`
              : "Signed in with password",
      };
    case "auth.password_accepted":
      return { text: d.next === "code" ? "Password accepted, code asked" : "Password accepted, two-factor setup asked" };
    case "auth.sign_in_failed":
      return { text: `Sign-in refused: ${REFUSED[String(d.reason)] ?? "not accepted"}`, bad: true };
    case "auth.second_factor_failed":
      return { text: "Wrong sign-in code", bad: true };
    case "auth.two_factor_enabled":
      return { text: "Two-factor sign-in set up" };
    case "auth.sign_out":
      return { text: "Signed out" };
    case "auth.step_up":
      return { text: "Password re-entered for a protected change" };
    case "auth.step_up_failed":
      return { text: "Password re-entry refused", bad: true };
    case "auth.password_changed":
      return { text: "Password changed" };
    case "auth.sessions_revoked":
      return { text: d.which === "one" ? "Signed out one other device" : "Signed out all other devices" };
    case "team.user_created":
      return { text: `Account created as ${role(d.role)}` };
    case "team.role_changed":
      return { text: `Role changed from ${role(d.from)} to ${role(d.to)}` };
    case "team.user_disabled":
      return { text: "Account disabled" };
    case "team.user_enabled":
      return { text: "Account enabled" };
    case "team.mfa_reset":
      return { text: "Two-factor sign-in reset" };
    case "team.sessions_revoked":
      return { text: "Signed out everywhere" };
    default:
      return { text: e.action };
  }
}

export function AuthActivity({ events, showActor, empty }: { events: AuthEvent[]; showActor: boolean; empty: string }) {
  if (events.length === 0) return <p className="muted">{empty}</p>;
  return (
    <table className="data-table" data-testid="auth-activity">
      <thead>
        <tr>
          <th>When</th>
          {showActor && <th>Account</th>}
          <th>What happened</th>
        </tr>
      </thead>
      <tbody>
        {events.map((e) => {
          const what = describeAuthEvent(e);
          return (
            <tr key={e.id}>
              <td className="tnum">{formatDateTime(e.at)}</td>
              {showActor && <td>{e.account ?? (e.actor === "unknown" ? <span className="muted">not an account</span> : e.actor)}</td>}
              <td>
                {what.bad ? <span className="chip chip--warn">{what.text}</span> : what.text}
                {/* A change someone else made to this account names who made it. */}
                {e.action.startsWith("team.") && <span className="muted"> · by {e.actor}</span>}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
