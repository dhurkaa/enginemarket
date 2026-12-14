import Image from "next/image";
import { useLinker } from "@/i18n/link";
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
  const lp = useLinker();
  return (
    <a className={`brand${small ? " brand--sm" : ""}`} href={lp("/")} aria-label={label}>
      <Image className="em-logo" src="/enginemarket-dark.png" width={1192} height={186} alt="EngineMarket" unoptimized loading={small ? "lazy" : "eager"} />
    </a>
  );
}
