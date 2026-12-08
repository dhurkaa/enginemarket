import { redirect } from "next/navigation";
import { beginEnrollment, currentSession, pendingEnrollment } from "@/lib/auth";
import { SignInShell } from "../shell";
import { EnrollForm } from "./enroll-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Set up two-factor sign-in" };

export default async function EnrollPage() {
  const s = await currentSession();
  if (!s) redirect("/admin/login");
  if (s.needs === "mfa") redirect("/admin/login/mfa");
  if (s.mfaEnabled) redirect("/admin/security");
  const pending = (await pendingEnrollment()) ?? (await beginEnrollment());
  if (!pending) redirect("/admin/login");
  const grouped = pending.secret.match(/.{1,4}/g)!.join(" ");
  return (
    <SignInShell
      title="Set up two-factor sign-in"
      lead={
        s.needs === "enroll"
          ? "Admin accounts need a second step at sign-in. Add EngineMarket to an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password, Bitwarden…)."
          : "Add EngineMarket to an authenticator app, then confirm with the first code it shows."
      }
    >
      <ol className="grid gap-3 prose-sm" style={{ listStyle: "decimal", paddingLeft: 18 }}>
        <li>In the app, choose “add account” and “enter a setup key”.</li>
        <li>
          Account: <b>{s.user.email}</b>. Key (time-based):
          <div className="secret-key" aria-label="Setup key">
            {grouped}
          </div>
        </li>
        <li>
          Or open this link on the phone that has the app:{" "}
          <a className="link" href={pending.uri}>
            add to authenticator
          </a>
        </li>
        <li>Enter the 6-digit code the app shows.</li>
      </ol>
      <EnrollForm />
    </SignInShell>
  );
}
