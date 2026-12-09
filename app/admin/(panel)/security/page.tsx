import { listAuthEvents, listSessions, requireSession } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { mfaRequired } from "@/lib/env";
import { ROLE_LABEL } from "@/lib/permissions";
import { changePasswordAction, revokeSessionAction } from "../../security-actions";
import { AuthActivity } from "../auth-activity";

export const metadata = { title: "Security" };
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

function device(ua: string) {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "";
  return [browser, os].filter(Boolean).join(" on ");
}

export default async function SecurityPage({ searchParams }: Props) {
  const sp = await searchParams;
  const s = await requireSession();
  const sessions = await listSessions(s.user.id, s.id);
  const activity = await listAuthEvents(s.user.id, 15);
  return (
    <div className="grid gap-6">
      <div className="admin-head">
        <div>
          <p className="label">Security</p>
          <h1 className="h2">Your account</h1>
          <p className="muted">
            {s.user.email} · {ROLE_LABEL[s.user.role]}
          </p>
        </div>
      </div>
      {sp.saved && (
        <p className="notice notice--ok" role="status">
          <span style={{ gridColumn: "1 / -1" }}>{sp.saved}</span>
        </p>
      )}
      {sp.error && (
        <p className="notice notice--alert" role="alert">
          <span style={{ gridColumn: "1 / -1" }}>{sp.error}</span>
        </p>
      )}

      <section className="admin-card grid gap-3">
        <h2 className="h4">Two-factor sign-in</h2>
        {s.mfaEnabled ? (
          <p className="prose-sm">
            <span className="chip chip--plain">on</span> A code from your authenticator app is asked at every sign-in. If you lose the phone, use a recovery code, or ask an owner
            to reset it under Team.
          </p>
        ) : (
          <div className="grid gap-3">
            <p className="prose-sm">
              <span className="chip chip--warn">off</span>{" "}
              {mfaRequired() ? "Required for every admin on this site." : "Strongly recommended: a stolen password alone then cannot open the admin."}
            </p>
            <a className="btn" href="/admin/login/enroll">
              Set up two-factor sign-in
            </a>
          </div>
        )}
      </section>

      <form action={changePasswordAction} className="admin-card grid gap-4">
        <h2 className="h4">Change password</h2>
        <div className="grid gap-4 md:grid-cols-3">
          <div className="field">
            <label htmlFor="current">Current password</label>
            <input id="current" name="current" type="password" autoComplete="current-password" className="input" required />
          </div>
          <div className="field">
            <label htmlFor="next">New password</label>
            <input id="next" name="next" type="password" autoComplete="new-password" className="input" minLength={12} required />
            <span className="field__hint">12+ characters, letters and digits.</span>
          </div>
          <div className="field">
            <label htmlFor="repeat">New password again</label>
            <input id="repeat" name="repeat" type="password" autoComplete="new-password" className="input" minLength={12} required />
          </div>
        </div>
        <button className="btn" type="submit">
          Change password and sign out other devices
        </button>
      </form>

      <section className="admin-card grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="h4">Signed in on</h2>
          {sessions.length > 1 && (
            <form action={revokeSessionAction}>
              <input type="hidden" name="session" value="others" />
              <button className="btn btn--secondary btn--sm" type="submit">
                Sign out everywhere else
              </button>
            </form>
          )}
        </div>
        <table className="data-table">
          <thead>
            <tr>
              <th>Device</th>
              <th>Signed in</th>
              <th>Last active</th>
              <th>
                <span className="sr-only">Action</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {sessions.map((x) => (
              <tr key={x.id}>
                <td>
                  {device(x.userAgent)} {x.current && <span className="chip chip--plain">this device</span>}
                </td>
                <td className="tnum">{formatDateTime(x.createdAt)}</td>
                <td className="tnum">{formatDateTime(x.lastSeenAt)}</td>
                <td>
                  {!x.current && (
                    <form action={revokeSessionAction}>
                      <input type="hidden" name="session" value={x.id} />
                      <button className="btn btn--secondary btn--sm" type="submit">
                        Sign out
                      </button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted" style={{ fontSize: "0.8125rem" }}>
          Sessions end after 8 hours without use and 3 days after sign-in.
        </p>
      </section>

      <section className="admin-card grid gap-3" aria-labelledby="activity-h">
        <h2 id="activity-h" className="h4">
          Recent activity on your account
        </h2>
        <AuthActivity events={activity} showActor={false} empty="Nothing recorded yet." />
        <p className="muted" style={{ fontSize: "0.8125rem" }}>
          Something here you did not do? Change your password now, then tell an owner.
        </p>
      </section>
    </div>
  );
}
