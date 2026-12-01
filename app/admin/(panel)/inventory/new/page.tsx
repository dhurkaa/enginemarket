import { nextEngineId } from "@/lib/inventory/repo";
import { EngineEditor } from "../engine-editor";

export const metadata = { title: "New listing" };

export default async function NewEnginePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  return <EngineEditor e={null} nextId={await nextEngineId()} notice={await searchParams} />;
}
