import { requirePermission } from "@/lib/auth";
import { notFound } from "next/navigation";
import { getEngineForAdmin } from "@/lib/inventory/repo";
import { EngineEditor } from "../engine-editor";

export const metadata = { title: "Edit listing" };

export default async function EditEnginePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  await requirePermission("inventory.read");
  const { id } = await params;
  const e = await getEngineForAdmin(id);
  if (!e) notFound();
  return <EngineEditor e={e} notice={await searchParams} />;
}
