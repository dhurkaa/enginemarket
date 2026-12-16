import { demoMode } from "@/lib/demo";
import { requireAdmin } from "@/lib/auth";
import { Mark, Wordmark } from "@/components/brand";
import { can, ROLE_LABEL, type Permission } from "@/lib/permissions";
import { getQueue } from "@/lib/admin/overview";
import { missingPriceCount, pendingOfferCount } from "@/lib/inventory/pricing";
import { logoutAction } from "../actions";
import { AdminNav, type NavGroup, type NavItem } from "./admin-nav";
import { CommandPalette, type Command } from "./command-palette";

export const dynamic = "force-dynamic";

type Entry = NavItem & { needs: Permission | null };

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdmin();
  const may = (p: Permission | null) => p == null || can(user.role, p);
  const q = await getQueue();
  const orders = q.toConfirm + q.transfers + q.toShip + q.attention;
  const missingPrices = can(user.role, "inventory.read") ? await missingPriceCount() : 0;
  const pendingOffers = can(user.role, "inventory.read") ? await pendingOfferCount() : 0;

  const groups: { label: string | null; items: Entry[] }[] = [
    { label: null, items: [{ href: "/admin", label: "Overview", exact: true, needs: null }] },
    {
      label: "Sales",
      items: [
        { href: "/admin/orders", label: "Orders", needs: "orders.read", badge: orders, urgent: q.attention > 0 },
        { href: "/admin/leads", label: "Enquiries", needs: "leads.read", badge: q.newLeads },
        { href: "/admin/reviews", label: "Reviews", needs: "reviews.moderate", badge: q.reviews },
        { href: "/admin/templates", label: "Reply templates", needs: "leads.read" },
      ],
    },
    {
      label: "Stock",
      items: [
        { href: "/admin/inventory", label: "Inventory", needs: "inventory.read" },
        { href: "/admin/pricing", label: "Pricing", needs: "inventory.read", badge: missingPrices + pendingOffers, urgent: missingPrices > 0 },
      ],
    },
    {
      label: "Business",
      items: [
        { href: "/admin/settings", label: "Settings", needs: "settings.read" },
        { href: "/admin/team", label: "Team", needs: "users.manage" },
        { href: "/admin/privacy", label: "Customer data", needs: "customers.privacy" },
        { href: "/admin/audit", label: "Audit log", needs: "audit.read" },
        { href: "/admin/security", label: "Security", needs: null },
      ],
    },
  ];
  const nav: NavGroup[] = groups
    .map((g) => ({ label: g.label, items: g.items.filter((i) => may(i.needs)).map(({ needs, ...i }) => (void needs, i)) }))
    .filter((g) => g.items.length > 0);

  const commands: Command[] = [
    ...nav.flatMap((g) => g.items.map((i) => ({ label: i.label, href: i.href }))),
    ...(may("inventory.write") ? [{ label: "Add a listing", href: "/admin/inventory/new", hint: "Inventory" }] : []),
    ...(may("orders.read") ? [{ label: "Orders that need attention", href: "/admin/orders?attention=1", hint: "Orders" }] : []),
    ...(may("leads.read") ? [{ label: "New enquiries", href: "/admin/leads?status=new", hint: "Enquiries" }] : []),
    ...(may("inventory.read") ? [{ label: "Listings with open questions", href: "/admin/inventory?flagged=1", hint: "Inventory" }] : []),
    ...(may("inventory.read") ? [{ label: "Listings without a public price", href: "/admin/pricing?missing=1", hint: "Pricing" }] : []),
    ...(may("inventory.read") ? [{ label: "Supplier offers awaiting review", href: "/admin/pricing/offers?status=pending_review", hint: "Pricing" }] : []),
    { label: "View the site", href: "/" },
  ];

  return (
    <div className="admin">
      <aside className="admin-side">
        <a className="brand" href="/admin" style={{ color: "var(--d-ink)" }}>
          <Mark size={26} />
          <Wordmark />
        </a>
        <CommandPalette commands={commands} />
        <AdminNav groups={nav} />
        <div className="admin-side__user">
          <span className="admin-side__who">
            {user.email}
            <small>{ROLE_LABEL[user.role]}</small>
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
        {demoMode() && (
          <p className="notice notice--warn" role="note" data-testid="demo-banner" style={{ marginBottom: 20 }}>
            <span style={{ gridColumn: "1 / -1" }}>
              <strong>Demo.</strong> This server runs on invented listings in a database of its own that is thrown away when it stops. Nothing here is real stock, and no mail or
              payment leaves this machine.
            </span>
          </p>
        )}
        {children}
      </main>
    </div>
  );
}
