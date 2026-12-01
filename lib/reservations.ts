/**
 * Binding holds on one listing, in the shared database. Two buyers can never hold the same listing at once:
 * the listing row is locked (SELECT … FOR UPDATE) inside the transaction that checks for an overlapping
 * active hold and inserts the new one, so concurrent requests on any number of server instances are
 * serialised by PostgreSQL itself.
 *
 * Holds are offered only when canReserve() allows it (lib/inventory/rules.ts): by default they are off and
 * every listing goes through an enquiry instead.
 */
import "server-only";
import { randomBytes } from "node:crypto";
import { site } from "@/config/site";
import { getDb, type Queryable } from "@/lib/db";
import { getEngineForAdmin } from "@/lib/inventory/repo";
import { canReserve } from "@/lib/inventory/rules";

export class ReservationConflict extends Error {
  constructor(
    public reason: "held" | "not_reservable" | "not_found",
    public until: string | null = null,
  ) {
    super(reason);
  }
}

export const newRef = (prefix: string) => `${prefix}-${randomBytes(4).toString("hex").toUpperCase()}`;

export async function activeHold(db: Queryable, engineId: string): Promise<{ ref: string; ends_at: string } | null> {
  const { rows } = await db.query<{ ref: string; ends_at: Date | string }>(
    "select ref, ends_at from reservations where engine_id = $1 and status = 'active' and ends_at > now() order by ends_at desc limit 1",
    [engineId],
  );
  if (!rows.length) return null;
  const e = rows[0].ends_at;
  return { ref: rows[0].ref, ends_at: e instanceof Date ? e.toISOString() : String(e) };
}

/**
 * Hold a listing for `site.features.reservationHours`. `leadId` links the hold to the buyer's enquiry.
 * Throws ReservationConflict when the listing is held, missing or not reservable.
 */
export async function createReservation(engineId: string, leadId: string | null, hours = site.features.reservationHours) {
  const engine = await getEngineForAdmin(engineId);
  if (!engine) throw new ReservationConflict("not_found");
  const db = await getDb();
  return db.transaction(async (tx) => {
    const locked = await tx.query("select id from engines where id = $1 for update", [engineId]);
    if (!locked.rows.length) throw new ReservationConflict("not_found");
    const held = await activeHold(tx, engineId);
    if (held) throw new ReservationConflict("held", held.ends_at);
    if (!canReserve(engine, null)) throw new ReservationConflict("not_reservable");
    const ref = newRef("R");
    const { rows } = await tx.query<{ ends_at: Date | string }>(
      `insert into reservations (ref, engine_id, lead_id, ends_at) values ($1, $2, $3, now() + make_interval(hours => $4)) returning ends_at`,
      [ref, engineId, leadId, hours],
    );
    const e = rows[0].ends_at;
    return { ref, until: e instanceof Date ? e.toISOString() : String(e) };
  });
}

/** Lower-level hold used by tests and by createReservation's lock path: no business-rule check. */
export async function holdUnchecked(engineId: string, hours = site.features.reservationHours) {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const locked = await tx.query("select id from engines where id = $1 for update", [engineId]);
    if (!locked.rows.length) throw new ReservationConflict("not_found");
    const held = await activeHold(tx, engineId);
    if (held) throw new ReservationConflict("held", held.ends_at);
    const ref = newRef("R");
    await tx.query("insert into reservations (ref, engine_id, ends_at) values ($1, $2, now() + make_interval(hours => $3))", [ref, engineId, hours]);
    return ref;
  });
}

export async function cancelReservation(ref: string) {
  const db = await getDb();
  await db.query("update reservations set status = 'cancelled' where ref = $1 and status = 'active'", [ref]);
}
