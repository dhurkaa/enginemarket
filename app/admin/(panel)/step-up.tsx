import { stepUpAction } from "../security-actions";
import { STEP_UP_MINUTES } from "@/lib/auth";

/** Password re-entry before a sensitive change. Unlocks it for a few minutes in this session only. */
export function StepUp({ fresh, back, what }: { fresh: boolean; back: string; what: string }) {
  if (fresh) {
    return (
      <p className="notice notice--ok" role="status">
        <span style={{ gridColumn: "1 / -1" }}>
          Password confirmed: you can {what} for the next {STEP_UP_MINUTES} minutes.
        </span>
      </p>
    );
  }
  return (
    <form action={stepUpAction} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="back" value={back} />
      <span className="field" style={{ minWidth: 220, flex: 1 }}>
        <label htmlFor={`stepup-${back}`}>Confirm your password to {what}</label>
        <input id={`stepup-${back}`} name="password" type="password" autoComplete="current-password" className="input" required />
      </span>
      <button className="btn btn--secondary" type="submit">
        Confirm
      </button>
    </form>
  );
}
