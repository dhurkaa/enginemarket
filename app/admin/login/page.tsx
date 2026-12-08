import { redirect } from "next/navigation";
import { currentSession } from "@/lib/auth";
import { Mark, Wordmark } from "@/components/brand";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  const s = await currentSession();
  if (s?.needs === "mfa") redirect("/admin/login/mfa");
  if (s?.needs === "enroll") redirect("/admin/login/enroll");
  if (s) redirect("/admin");
  return (
    <main id="main" className="on-dark grid min-h-screen place-items-center px-5">
      <div className="grid w-full max-w-[420px] gap-8">
        <a className="brand" href="/" aria-label="EngineMarket home" style={{ color: "var(--d-ink)" }}>
          <Mark size={32} />
          <Wordmark />
        </a>
        <div className="panel" style={{ color: "var(--ink)" }}>
          <div className="grid gap-2">
            <h1 className="h3">Staff sign-in</h1>
            <p className="prose-sm">Orders, inventory, enquiries and settings. Admin accounts use two-factor sign-in.</p>
          </div>
          <LoginForm />
        </div>
      </div>
    </main>
  );
}
