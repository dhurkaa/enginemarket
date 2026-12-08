"use client";

import { useActionState } from "react";
import { secondFactorAction } from "../../actions";

export function CodeForm() {
  const [state, action, pending] = useActionState(secondFactorAction, undefined);
  return (
    <form action={action} className="grid gap-5">
      <div className="field">
        <label htmlFor="code">Code</label>
        <input id="code" name="code" className="input input--mono" inputMode="text" autoComplete="one-time-code" autoFocus required maxLength={20} aria-describedby="code-hint" />
        <span className="field__hint" id="code-hint">
          6 digits from the app, or a recovery code like abcde-12345.
        </span>
      </div>
      {state?.error && (
        <p className="notice notice--alert" role="alert">
          {state.error}
        </p>
      )}
      <button className="btn btn--block" type="submit" aria-disabled={pending}>
        {pending ? <span className="spinner" aria-hidden="true" /> : null}
        {pending ? "Checking" : "Continue"}
      </button>
    </form>
  );
}
