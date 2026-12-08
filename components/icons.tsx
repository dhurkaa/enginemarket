type P = { size?: number; className?: string };
const base = (size: number) => ({ width: size, height: size, viewBox: "0 0 20 20", fill: "none", "aria-hidden": true as const });

export const Arrow = ({ size = 16, className = "arrow" }: P) => (
  <svg {...base(size)} className={className}>
    <path d="M3.5 10h12M11 5.5L15.5 10 11 14.5" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);
export const ArrowLeft = ({ size = 18 }: P) => (
  <svg {...base(size)}>
    <path d="M16.5 10h-12M9 5.5L4.5 10 9 14.5" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);
export const Search = ({ size = 18 }: P) => (
  <svg {...base(size)}>
    <circle cx="8.75" cy="8.75" r="5.5" stroke="currentColor" strokeWidth="1.5" />
    <path d="M13 13l4 4" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);
export const Menu = ({ size = 20 }: P) => (
  <svg {...base(size)}>
    <path d="M3 6.5h14M3 13.5h14" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);
export const Close = ({ size = 20 }: P) => (
  <svg {...base(size)}>
    <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);
export const Grid = ({ size = 18 }: P) => (
  <svg {...base(size)}>
    <rect x="3" y="3" width="5.5" height="5.5" stroke="currentColor" strokeWidth="1.5" />
    <rect x="11.5" y="3" width="5.5" height="5.5" stroke="currentColor" strokeWidth="1.5" />
    <rect x="3" y="11.5" width="5.5" height="5.5" stroke="currentColor" strokeWidth="1.5" />
    <rect x="11.5" y="11.5" width="5.5" height="5.5" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);
export const Rows = ({ size = 18 }: P) => (
  <svg {...base(size)}>
    <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);
export const Check = ({ size = 14 }: P) => (
  <svg {...base(size)}>
    <path d="M4 10.5l4 4 8-9" stroke="currentColor" strokeWidth="1.75" />
  </svg>
);
export const Dot = ({ size = 14 }: P) => (
  <svg {...base(size)}>
    <circle cx="10" cy="10" r="3.5" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);
export const Info = ({ size = 18 }: P) => (
  <svg {...base(size)}>
    <circle cx="10" cy="10" r="7.25" stroke="currentColor" strokeWidth="1.5" />
    <path d="M10 9v5M10 6.2v.1" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);
export const Expand = ({ size = 18 }: P) => (
  <svg {...base(size)}>
    <path d="M3.5 8V3.5H8M12 3.5h4.5V8M16.5 12v4.5H12M8 16.5H3.5V12" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);
export const Filter = ({ size = 18 }: P) => (
  <svg {...base(size)}>
    <path d="M3 5.5h14M6 10h8M8.5 14.5h3" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);
export const Camera = ({ size = 22 }: P) => (
  <svg {...base(size)}>
    <path d="M2.75 6.5h3l1.5-2h5.5l1.5 2h3v9.75H2.75z" stroke="currentColor" strokeWidth="1.25" />
    <circle cx="10" cy="11" r="3" stroke="currentColor" strokeWidth="1.25" />
  </svg>
);
export const Chevron = ({ size = 12 }: P) => (
  <svg {...base(size)}>
    <path d="M7.5 4l6 6-6 6" stroke="currentColor" strokeWidth="2.2" />
  </svg>
);


export const Bookmark = ({ size = 18, filled = false }: P & { filled?: boolean }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill={filled ? "currentColor" : "none"} aria-hidden="true">
    <path d="M5.5 3h9a.5.5 0 0 1 .5.5V17l-5-3.4L5 17V3.5a.5.5 0 0 1 .5-.5Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
  </svg>
);
export const Compare = ({ size = 18 }: P) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <rect x="2.75" y="4" width="5.5" height="12" rx="1" stroke="currentColor" strokeWidth="1.5" />
    <rect x="11.75" y="4" width="5.5" height="12" rx="1" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);
export const Printer = ({ size = 18 }: P) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path d="M6 7V3h8v4M6 14H3.5V8a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1v6H14" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    <rect x="6" y="11.5" width="8" height="5.5" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
  </svg>
);
export const Plus = ({ size = 16 }: P) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);
