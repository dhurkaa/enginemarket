"use client";

import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/admin", label: "Overview", exact: true },
  { href: "/admin/orders", label: "Orders" },
  { href: "/admin/leads", label: "Enquiries" },
  { href: "/admin/reviews", label: "Reviews" },
  { href: "/admin/inventory", label: "Inventory" },
  { href: "/admin/inventory/new", label: "Add a listing", exact: true },
  { href: "/admin/settings", label: "Settings" },
];

export function AdminNav() {
  const path = usePathname();
  return (
    <nav aria-label="Admin">
      {ITEMS.map((i) => {
        const active = i.exact ? path === i.href : path.startsWith(i.href) && !(i.href === "/admin/inventory" && path === "/admin/inventory/new");
        return (
          <a key={i.href} href={i.href} aria-current={active ? "page" : undefined}>
            {i.label}
          </a>
        );
      })}
    </nav>
  );
}
