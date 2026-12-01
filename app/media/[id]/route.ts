import { readBlob } from "@/lib/media";

export const dynamic = "force-dynamic";

/** GET /media/<uuid> — an uploaded photograph. Content-addressed by id, so it can be cached for a year. */
export async function GET(req: Request, ctx: RouteContext<"/media/[id]">) {
  const { id } = await ctx.params;
  const blob = await readBlob(id);
  if (!blob) return new Response("Not found", { status: 404 });
  const etag = `"${blob.sha256.slice(0, 32)}"`;
  if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: { ETag: etag } });
  return new Response(new Uint8Array(blob.bytes), {
    headers: {
      "Content-Type": blob.type,
      "Cache-Control": "public, max-age=31536000, immutable",
      ETag: etag,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
