"use client";

import { usePathname } from "next/navigation";

export interface NavItem {
  href: string;
  label: string;
  exact?: boolean;
  /** How many things here are waiting for a person. */
  badge?: number;
  /** Money needs a person: shown in the accent colour instead of the neutral count. */
  urgent?: boolean;
}
export interface NavGroup {
  label: string | null;
  items: NavItem[];
}

/** Items are chosen on the server from the user's permissions; this only marks the current page. */
export function AdminNav({ groups }: { groups: NavGroup[] }) {
  const path = usePathname();
  return (
    <nav aria-label="Admin">
      {groups.map((g) => (
        <div key={g.label ?? "top"} className="admin-nav__group">
          {g.label && <p className="admin-nav__label">{g.label}</p>}
          {g.items.map((i) => {
            const active = i.exact ? path === i.href : path.startsWith(i.href);
            return (
              <a key={i.href} href={i.href} aria-current={active ? "page" : undefined}>
                {i.label}
                {i.badge ? (
                  <span className={`nav-badge${i.urgent ? " nav-badge--urgent" : ""}`} aria-label={`${i.badge} waiting`}>
                    {i.badge}
                  </span>
                ) : null}
              </a>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
