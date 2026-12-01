import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import { isSandbox } from "@/lib/payments";
import { formatEur } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Test payment", robots: { index: false, follow: false } };

/**
 * The sandbox's stand-in for a provider's hosted checkout (PAYMENTS_SANDBOX=true only). Its buttons send a
 * signed notification through the real webhook handling. It says plainly that no money moves.
 */
export default async function SandboxPay({ params }: { params: Promise<{ id: string }> }) {
  if (!isSandbox()) notFound();
  const { id } = await params;
  if (!/^sbx_[0-9a-f]+$/.test(id)) notFound();
  const db = await getDb();
  const p = (
    await db.query<{ amount: number; status: string; ref: string }>(
      "select p.amount::float8 as amount, p.status, o.ref from payments p join orders o on o.id = p.order_id where p.provider = 'sandbox' and p.provider_ref = $1",
      [id],
    )
  ).rows[0];
  if (!p) notFound();
  return (
    <main>
      <div className="wrap" style={{ paddingBlock: "64px 104px", maxWidth: 640 }}>
        <div className="form-card sandbox">
          <p className="sandbox__banner" role="note">
            TEST PAYMENT — sandbox mode. No card is charged and no money moves.
          </p>
          <div className="form-card__head">
            <h1>Pay {formatEur(p.amount)}</h1>
            <p>Order {p.ref}</p>
          </div>
          {p.status !== "pending" ? (
            <p className="muted">This test session is already {p.status}.</p>
          ) : (
            <form action="/api/payments/sandbox" method="post" className="sandbox__actions">
              <input type="hidden" name="ref" value={id} />
              <button className="btn btn--red btn--block" type="submit" name="outcome" value="succeeded">
                Pay {formatEur(p.amount)} (test)
              </button>
              <button className="btn btn--outline btn--block" type="submit" name="outcome" value="failed">
                Decline the card (test)
              </button>
              <button className="btn btn--outline btn--block" type="submit" name="outcome" value="cancel">
                Cancel and return
              </button>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
