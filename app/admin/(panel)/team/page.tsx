import { listAuthEvents, requirePermission, requireSession, stepUpFresh } from "@/lib/auth";
import { AuthActivity } from "../auth-activity";
import { getDb } from "@/lib/db";
import { formatDateTime } from "@/lib/format";
import { PERMISSIONS, ROLE_LABEL, ROLE_PERMISSIONS, ROLES, type Role } from "@/lib/permissions";
import { updateUserAction } from "../../security-actions";
import { StepUp } from "../step-up";
import { CreateUser } from "./create-user";

export const metadata = { title: "Team" };
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export default async function TeamPage({ searchParams }: Props) {
  const sp = await searchParams;
  const me = await requirePermission("users.manage");
  const s = await requireSession();
  const fresh = stepUpFresh(s);
  const db = await getDb();
  const users = (
    await db.query<{ id: string; email: string; name: string; role: Role; disabled: boolean; totp_enabled_at: Date | null; last_login_at: Date | null }>(
      "select id, email, name, role, disabled, totp_enabled_at, last_login_at from admin_users order by disabled, role, email",
    )
  ).rows;
  const activity = await listAuthEvents(null, 30);

  return (
    <div className="grid gap-6">
      <div className="admin-head">
        <div>
          <p className="label">Team</p>
          <h1 className="h2">Who can do what</h1>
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
        <StepUp fresh={fresh} back="/admin/team" what="change team accounts" />
      </section>

      <section className="admin-card">
        <table className="data-table">
          <thead>
            <tr>
              <th>Account</th>
              <th>Role</th>
              <th>Two-factor</th>
              <th>Last sign-in</th>
              <th>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} style={u.disabled ? { opacity: 0.6 } : undefined}>
                <td>
                  <b>{u.name}</b>
                  <br />
                  <span className="muted">{u.email}</span>
                  {u.disabled && <span className="chip chip--warn">disabled</span>}
                </td>
                <td>
                  <form action={updateUserAction} className="flex items-center gap-2">
                    <input type="hidden" name="id" value={u.id} />
                    <input type="hidden" name="op" value="role" />
                    <label className="sr-only" htmlFor={`role-${u.id}`}>
                      Role of {u.email}
                    </label>
                    <select id={`role-${u.id}`} name="role" className="select" defaultValue={u.role} disabled={!fresh}>
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABEL[r]}
                        </option>
                      ))}
                    </select>
                    <button className="btn btn--secondary btn--sm" type="submit" disabled={!fresh}>
                      Save
                    </button>
                  </form>
                </td>
                <td>{u.totp_enabled_at ? <span className="chip chip--plain">on</span> : <span className="chip chip--warn">off</span>}</td>
                <td className="tnum">{u.last_login_at ? formatDateTime(new Date(u.last_login_at).toISOString()) : "never"}</td>
                <td>
                  <div className="flex flex-wrap gap-2">
                    {u.id !== me.id && (
                      <form action={updateUserAction}>
                        <input type="hidden" name="id" value={u.id} />
                        <input type="hidden" name="op" value={u.disabled ? "enable" : "disable"} />
                        <button className="btn btn--secondary btn--sm" type="submit" disabled={!fresh}>
                          {u.disabled ? "Enable" : "Disable"}
                        </button>
                      </form>
                    )}
                    {u.totp_enabled_at && (
                      <form action={updateUserAction}>
                        <input type="hidden" name="id" value={u.id} />
                        <input type="hidden" name="op" value="reset_mfa" />
                        <button className="btn btn--secondary btn--sm" type="submit" disabled={!fresh}>
                          Reset two-factor
                        </button>
                      </form>
                    )}
                    <form action={updateUserAction}>
                      <input type="hidden" name="id" value={u.id} />
                      <input type="hidden" name="op" value="signout" />
                      <button className="btn btn--secondary btn--sm" type="submit" disabled={!fresh}>
                        Sign out everywhere
                      </button>
                    </form>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {fresh && <CreateUser />}

      <section className="admin-card grid gap-3" aria-labelledby="signins-h">
        <h2 id="signins-h" className="h4">
          Sign-in activity, all accounts
        </h2>
        <AuthActivity events={activity} showActor empty="Nothing recorded yet." />
        <p className="muted" style={{ fontSize: "0.8125rem" }}>
          The last 30 events. Refused attempts for an address that is not an account are listed without the address that was typed.
        </p>
      </section>

      <section className="admin-card grid gap-3">
        <h2 className="h4">Roles</h2>
        <div style={{ overflowX: "auto" }}>
          <table className="data-table" style={{ fontSize: "0.8125rem" }}>
            <thead>
              <tr>
                <th>Permission</th>
                {ROLES.map((r) => (
                  <th key={r}>{ROLE_LABEL[r].split(" ")[0]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {PERMISSIONS.map((p) => (
                <tr key={p}>
                  <td className="mono">{p}</td>
                  {ROLES.map((r) => (
                    <td key={r} aria-label={ROLE_PERMISSIONS[r].includes(p) ? "yes" : "no"}>
                      {ROLE_PERMISSIONS[r].includes(p) ? "●" : ""}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
