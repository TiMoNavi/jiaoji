import type { EventRow, Transaction } from "./types";
import { eventProfiles } from "../db";
import { desc, eq } from "drizzle-orm";
import { buildEventProfile } from "../defaults";
import type { EventKind } from "@jiaoji/schema";

export async function saveProfile(tx: Transaction, row: EventRow) {
  const [latest] = await tx
    .select()
    .from(eventProfiles)
    .where(eq(eventProfiles.eventId, row.id))
    .orderBy(desc(eventProfiles.version))
    .limit(1);
  const version = (latest?.version ?? 0) + 1;
  const profile = buildEventProfile({
    kind: row.kind as EventKind,
    audience: row.audience,
    capacity: row.info.capacity,
    version,
  });
  await tx.insert(eventProfiles).values({ eventId: row.id, version, profile });
}
