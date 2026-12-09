import { NextResponse, type NextRequest } from "next/server";
import { currentAdmin } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { serverError } from "@/lib/api";
import { emailHash, exportCustomer, normaliseEmail } from "@/lib/privacy";

export const dynamic = "force-dynamic";

/** Download of everything held about one address, as a JSON file. The export is recorded in the audit log. */
export async function GET(req: NextRequest) {
  const user = await currentAdmin();
  if (!user) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  if (!can(user.role, "customers.privacy")) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const email = normaliseEmail(req.nextUrl.searchParams.get("email") ?? "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return NextResponse.json({ error: "email" }, { status: 400 });
  try {
    const data = await exportCustomer(email, user.email);
    return new NextResponse(JSON.stringify(data, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        // Named by a short hash, so the address itself is not written into download histories.
        "Content-Disposition": `attachment; filename="customer-data-${emailHash(email).slice(0, 10)}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return serverError(err);
  }
}
