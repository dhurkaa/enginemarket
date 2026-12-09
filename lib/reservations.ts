import "server-only";
import { randomBytes } from "node:crypto";
import { site } from "@/config/site";
import { getDb, type Queryable } from "@/lib/db";
import { getEngineForAdmin } from "@/lib/inventory/repo";
import { canReserve } from "@/lib/inventory/rules";
import { invalidate } from "@/lib/cache";

/** A hold changes what the catalogue shows as available. */
const changesStock =
  <A extends unknown[], R>(fn: (...args: A) => Promise<R>) =>
  async (...args: A): Promise<R> => {
    try {
      return await fn(...args);
    } finally {
      invalidate("inventory");
    }
  };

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
 * Takes the unit for a quote hold. Quote holds and orders share one record of who holds a unit
 * (`allocations`, one row per engine), always written while the engine row is locked, so a unit on hold
 * cannot be bought online and a unit in an open order cannot be put on hold.
 */
async function takeUnit(tx: Queryable, engineId: string, leadId: string | null, hours: number) {
  const locked = await tx.query("select id from engines where id = $1 for update", [engineId]);
  if (!locked.rows.length) throw new ReservationConflict("not_found");
  await tx.query("delete from allocations a using reservations r where a.reservation_id = r.id and a.engine_id = $1 and (r.status <> 'active' or r.ends_at <= now())", [engineId]);
  const held = await activeHold(tx, engineId);
  if (held) throw new ReservationConflict("held", held.ends_at);
  const taken = await tx.query("select 1 from allocations where engine_id = $1", [engineId]);
  if (taken.rows.length) throw new ReservationConflict("held", null);
  const ref = newRef("R");
  const { rows } = await tx.query<{ id: string; ends_at: Date | string }>(
    "insert into reservations (ref, engine_id, lead_id, ends_at) values ($1, $2, $3, now() + make_interval(hours => $4)) returning id, ends_at",
    [ref, engineId, leadId, hours],
  );
  await tx.query("insert into allocations (engine_id, reservation_id) values ($1, $2)", [engineId, rows[0].id]);
  const e = rows[0].ends_at;
  return { ref, until: e instanceof Date ? e.toISOString() : String(e) };
}

/** Takes a quote hold inside the caller's transaction (the enquiry and its hold are stored together). */
export async function reserveIn(tx: Queryable, engineId: string, leadId: string | null, hours = site.features.reservationHours) {
  return takeUnit(tx, engineId, leadId, hours);
}

export const createReservation = changesStock(createReservationImpl);
async function createReservationImpl(engineId: string, leadId: string | null, hours = site.features.reservationHours) {
  const engine = await getEngineForAdmin(engineId);
  if (!engine) throw new ReservationConflict("not_found");
  if (!canReserve(engine, null)) throw new ReservationConflict("not_reservable");
  const db = await getDb();
  return db.transaction((tx) => takeUnit(tx, engineId, leadId, hours));
}

export const holdUnchecked = changesStock(holdUncheckedImpl);
async function holdUncheckedImpl(engineId: string, hours = site.features.reservationHours) {
  const db = await getDb();
  return (await db.transaction((tx) => takeUnit(tx, engineId, null, hours))).ref;
}

export const cancelReservation = changesStock(cancelReservationImpl);
async function cancelReservationImpl(ref: string) {
  const db = await getDb();
  await db.transaction(async (tx) => {
    const r = await tx.query<{ id: string }>("update reservations set status = 'cancelled' where ref = $1 and status = 'active' returning id", [ref]);
    if (r.rows.length) await tx.query("delete from allocations where reservation_id = $1", [r.rows[0].id]);
  });
}
