import { Mark, Wordmark } from "@/components/brand";

/** The frame shared by every sign-in step. */
export function SignInShell({ title, lead, children }: { title: string; lead: string; children: React.ReactNode }) {
  return (
    <main id="main" className="on-dark grid min-h-screen place-items-center px-5 py-10">
      <div className="grid w-full max-w-[460px] gap-8">
        <a className="brand" href="/" aria-label="EngineMarket home" style={{ color: "var(--d-ink)" }}>
          <Mark size={32} />
          <Wordmark />
        </a>
        <div className="panel" style={{ color: "var(--ink)" }}>
          <div className="grid gap-2">
            <h1 className="h3">{title}</h1>
            <p className="prose-sm">{lead}</p>
          </div>
          {children}
        </div>
      </div>
    </main>
  );
}
