import type { Db } from "@jiaoji/db";
import type { CardReader, ObjectStore } from "@jiaoji/server";
import type { EventActivities, EventSignups, EventRosters } from "./types";

export function createEventRuntime(
  db: Db,
  clock = () => new Date(),
  objects: ObjectStore | undefined,
  signups: EventSignups,
  cardsOf: CardReader,
  rosters: EventRosters,
  activities?: EventActivities,
) {
  return { db, clock, objects, signups, cardsOf, rosters, activities };
}

export type EventRuntime = ReturnType<typeof createEventRuntime>;
