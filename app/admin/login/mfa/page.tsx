import { redirect } from "next/navigation";
import { currentSession } from "@/lib/auth";
import { SignInShell } from "../shell";
import { CodeForm } from "./code-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Two-factor sign-in" };

export default async function MfaPage() {
  const s = await currentSession();
  if (!s) redirect("/admin/login");
  if (s.needs === "enroll") redirect("/admin/login/enroll");
  if (!s.needs) redirect("/admin");
  return (
    <SignInShell title="Enter your sign-in code" lead="Open your authenticator app and enter the 6-digit code for EngineMarket. Lost your phone? Use one of your recovery codes.">
      <CodeForm />
    </SignInShell>
  );
}
