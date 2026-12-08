"use client";

import { usePathname } from "next/navigation";

export interface NavItem {
  href: string;
  label: string;
  exact?: boolean;
  badge?: number;
}

/** Items are chosen on the server from the user's permissions; this only marks the current page. */
export function AdminNav({ items }: { items: NavItem[] }) {
  const path = usePathname();
  return (
    <nav aria-label="Admin">
      {items.map((i) => {
        const active = i.exact ? path === i.href : path.startsWith(i.href) && !(i.href === "/admin/inventory" && path === "/admin/inventory/new");
        return (
          <a key={i.href} href={i.href} aria-current={active ? "page" : undefined}>
            {i.label}
            {i.badge ? (
              <span className="nav-badge" aria-label={`${i.badge} need attention`}>
                {i.badge}
              </span>
            ) : null}
          </a>
        );
      })}
    </nav>
  );
}
