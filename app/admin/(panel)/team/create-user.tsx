"use client";

import { useActionState } from "react";
import { createUserAction } from "../../security-actions";
import { ROLE_LABEL, ROLES } from "@/lib/permissions";

export function CreateUser() {
  const [state, action, pending] = useActionState(createUserAction, undefined);
  return (
    <form action={action} className="admin-card grid gap-4">
      <h2 className="h4">Add a team member</h2>
      <div className="grid gap-4 md:grid-cols-3">
        <div className="field">
          <label htmlFor="nu-email">Email</label>
          <input id="nu-email" name="email" type="email" className="input" required />
        </div>
        <div className="field">
          <label htmlFor="nu-name">Name</label>
          <input id="nu-name" name="name" className="input" />
        </div>
        <div className="field">
          <label htmlFor="nu-role">Role</label>
          <select id="nu-role" name="role" className="select" defaultValue="staff">
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </div>
      </div>
      {state?.error && (
        <p className="notice notice--alert" role="alert">
          <span style={{ gridColumn: "1 / -1" }}>{state.error}</span>
        </p>
      )}
      {state?.created && (
        <div className="notice notice--ok" role="status">
          <span style={{ gridColumn: "1 / -1" }} className="grid gap-2">
            <span>
              Account created for <b>{state.created.email}</b>. Give them this first password through a separate channel; it is not shown again. They set up
              two-factor sign-in at their first sign-in and should change the password under Security.
            </span>
            <span className="secret-key">{state.created.password}</span>
          </span>
        </div>
      )}
      <button className="btn" type="submit" aria-disabled={pending}>
        Create account
      </button>
    </form>
  );
}
