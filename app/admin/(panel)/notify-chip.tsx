/** What really happened to a notification mail: sent, only logged (no provider), or failed. */
export function NotifyChip({ n }: { n?: { mode: string; delivered: boolean; error?: string } }) {
  if (!n) return <span className="chip chip--muted">—</span>;
  if (n.delivered) return <span className="chip chip--ok">sent</span>;
  if (n.mode === "console" || n.error?.startsWith("no recipient"))
    return (
      <span className="chip chip--warn" title={n.error ?? "No mail provider configured: only logged"}>
        not sent
      </span>
    );
  return (
    <span className="chip chip--alert" title={n.error}>
      failed
    </span>
  );
}
