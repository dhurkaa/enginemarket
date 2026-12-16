import { requirePermission } from "@/lib/auth";
import { notFound } from "next/navigation";
import { getEngineForAdmin } from "@/lib/inventory/repo";
import { listSuppliers, offersByEngine, priceHistory } from "@/lib/inventory/pricing";
import { EngineEditor } from "../engine-editor";

export const metadata = { title: "Edit listing" };

export default async function EditEnginePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  await requirePermission("inventory.read");
  const { id } = await params;
  const e = await getEngineForAdmin(id);
  if (!e) notFound();
  const [suppliers, offers, history] = await Promise.all([listSuppliers(), offersByEngine(e.id), priceHistory(e.id, 15)]);
  return <EngineEditor e={e} notice={await searchParams} suppliers={suppliers} offers={offers} history={history} />;
}
