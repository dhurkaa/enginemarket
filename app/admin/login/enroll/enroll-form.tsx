"use client";

import { useActionState } from "react";
import { enrollAction } from "../../actions";

export function EnrollForm() {
  const [state, action, pending] = useActionState(enrollAction, undefined);
  if (state?.recovery) {
    return (
      <div className="grid gap-4" role="status">
        <p className="notice notice--ok">
          <span style={{ gridColumn: "1 / -1" }}>Two-factor sign-in is on.</span>
        </p>
        <p className="prose-sm">
          <b>Recovery codes.</b> Each works once if you lose your phone. Store them in your password manager now: they are not shown again.
        </p>
        <ul className="recovery-codes" aria-label="Recovery codes">
          {state.recovery.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <a className="btn btn--block" href="/admin">
          I have saved them, continue
        </a>
      </div>
    );
  }
  return (
    <form action={action} className="grid gap-5">
      <div className="field">
        <label htmlFor="code">Code from the app</label>
        <input id="code" name="code" className="input input--mono" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" required maxLength={7} />
      </div>
      {state?.error && (
        <p className="notice notice--alert" role="alert">
          {state.error}
        </p>
      )}
      <button className="btn btn--block" type="submit" aria-disabled={pending}>
        {pending ? <span className="spinner" aria-hidden="true" /> : null}
        {pending ? "Checking" : "Turn on two-factor sign-in"}
      </button>
    </form>
  );
}
