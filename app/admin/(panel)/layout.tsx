import { requireAdmin } from "@/lib/auth";
import { Mark, Wordmark } from "@/components/brand";
import { logoutAction } from "../actions";
import { AdminNav } from "./admin-nav";

export const dynamic = "force-dynamic";

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdmin();
  return (
    <div className="admin">
      <aside className="admin-side">
        <a className="brand" href="/admin" style={{ color: "var(--d-ink)" }}>
          <Mark size={26} />
          <Wordmark />
        </a>
        <AdminNav />
        <div style={{ marginTop: "auto", display: "grid", gap: 10, fontSize: "0.8125rem" }}>
          <span style={{ wordBreak: "break-all", color: "var(--d-muted)" }}>
            {user.email}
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
