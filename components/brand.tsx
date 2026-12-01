/**
 * The EngineMarket mark: three forward slashes in signal red, like the rake of a speed line. Drawn as
 * parallelograms on a 34 × 24 grid so it stays crisp at 20 px and in the favicon.
 */
export function Mark({ size = 30, className = "brand__mark" }: { size?: number; className?: string }) {
  return (
    <svg width={(size * 34) / 24} height={size} viewBox="0 0 34 24" fill="none" aria-hidden="true" className={className}>
      <path d="M7.2 0h4.4L4.4 24H0z" fill="#E5313B" />
      <path d="M18.2 0h4.4l-7.2 24H11z" fill="#E5313B" />
      <path d="M29.2 0h4.4l-7.2 24H22z" fill="#E5313B" />
    </svg>
  );
}

export function Wordmark() {
  return <span className="brand__word">EngineMarket</span>;
}

export function Logo({ label, small = false }: { label: string; small?: boolean }) {
  return (
    <a className={`brand${small ? " brand--sm" : ""}`} href="/" aria-label={label}>
      <Mark size={small ? 20 : 24} />
      <Wordmark />
    </a>
  );
}
