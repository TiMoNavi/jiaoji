import type { Db } from "@jiaoji/db";
import type { EventGate } from "@jiaoji/schema";
import { and, eq, or } from "drizzle-orm";
import { activities } from "../db";
import type { SetupRow } from "../integration";
import { isUpcoming } from "../opening";
import { configuredRows } from "../presets/status";
import { listSettings } from "./store";

/** 先核对同场所有依赖，再限定到要读的实例和版本。查询内容时不带出其他板块的口令或参与记录。 */
export async function sourceFilter(
  db: Pick<Db, "select">,
  eventId: string,
  event: EventGate | undefined,
  accepts: (row: SetupRow) => boolean,
  now?: Date,
) {
  const rows = configuredRows(await listSettings(db, eventId), event);
  const current = rows.filter(
    (row) => row.open && accepts(row) && (!now || !isUpcoming(row.config, now)),
  );
  if (!current.length) return null;
  return and(
    eq(activities.eventId, eventId),
    eq(activities.open, true),
    or(
      ...current.map((row) => and(eq(activities.id, row.id), eq(activities.version, row.version))),
    ),
  );
}
