/** The one path every payment notification takes: verify the signature, then apply it idempotently. */
import "server-only";
import { providerByName } from "@/lib/payments";
import { applyPaymentEvent } from "@/lib/orders/service";

export type WebhookResult = { status: number; body: Record<string, unknown> };

export async function processWebhook(providerName: string, headers: Headers, raw: string): Promise<WebhookResult> {
  const provider = providerByName(providerName);
  if (!provider) return { status: 404, body: { error: "unknown provider" } };
  let ev;
  try {
    ev = provider.verify(headers, raw);
  } catch {
    return { status: 400, body: { error: "unreadable" } };
  }
  if (ev === "invalid") return { status: 400, body: { error: "signature" } };
  if (ev === null) return { status: 200, body: { received: true, ignored: true } };
  const result = await applyPaymentEvent(provider.name, ev);
  return { status: 200, body: { received: true, result } };
}
