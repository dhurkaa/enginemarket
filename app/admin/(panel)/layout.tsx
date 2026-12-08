import { requireAdmin } from "@/lib/auth";
import { Mark, Wordmark } from "@/components/brand";
import { can, ROLE_LABEL, type Permission } from "@/lib/permissions";
import { getDb } from "@/lib/db";
import { logoutAction } from "../actions";
import { AdminNav, type NavItem } from "./admin-nav";

export const dynamic = "force-dynamic";

const ITEMS: (NavItem & { needs: Permission | null })[] = [
  { href: "/admin", label: "Overview", exact: true, needs: null },
  { href: "/admin/orders", label: "Orders", needs: "orders.read" },
  { href: "/admin/leads", label: "Enquiries", needs: "leads.read" },
  { href: "/admin/reviews", label: "Reviews", needs: "reviews.moderate" },
  { href: "/admin/inventory", label: "Inventory", needs: "inventory.read" },
  { href: "/admin/inventory/new", label: "Add a listing", exact: true, needs: "inventory.write" },
  { href: "/admin/settings", label: "Settings", needs: "settings.read" },
  { href: "/admin/team", label: "Team", needs: "users.manage" },
  { href: "/admin/security", label: "Security", needs: null },
];

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdmin();
  let attention = 0;
  if (can(user.role, "orders.read")) {
    const db = await getDb();
    attention = (await db.query<{ n: number }>("select count(*)::int as n from orders where cardinality(attention) > 0")).rows[0].n;
  }
  const items: NavItem[] = ITEMS.filter((i) => i.needs == null || can(user.role, i.needs)).map((i) => ({
    href: i.href,
    label: i.label,
    exact: i.exact,
    badge: i.href === "/admin/orders" ? attention : undefined,
  }));
  return (
    <div className="admin">
      <aside className="admin-side">
        <a className="brand" href="/admin" style={{ color: "var(--d-ink)" }}>
          <Mark size={26} />
          <Wordmark />
        </a>
        <AdminNav items={items} />
        <div style={{ marginTop: "auto", display: "grid", gap: 10, fontSize: "0.8125rem" }}>
          <span style={{ wordBreak: "break-all", color: "var(--d-muted)" }}>
            {user.email}
            <br />
            {ROLE_LABEL[user.role]}
          </span>
          <div className="flex gap-2">
            <a className="btn btn--ghost-dark btn--sm" href="/" target="_blank" rel="noopener">
              View site
            </a>
            <form action={logoutAction}>
              <button className="btn btn--ghost-dark btn--sm" type="submit">
                Sign out
              </button>
            </form>
          </div>
        </div>
      </aside>
      <main id="main" className="admin-main">
        {children}
      </main>
    </div>
  );
}
