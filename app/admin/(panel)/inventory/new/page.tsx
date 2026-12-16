import { requirePermission } from "@/lib/auth";
import { nextEngineId } from "@/lib/inventory/repo";
import { listSuppliers } from "@/lib/inventory/pricing";
import { EngineEditor } from "../engine-editor";

export const metadata = { title: "New listing" };

export default async function NewEnginePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requirePermission("inventory.write");
  return <EngineEditor e={null} nextId={await nextEngineId()} notice={await searchParams} suppliers={await listSuppliers()} />;
}
