import type { Db } from "@jiaoji/db";
import type { CardReader, Conversations, ObjectStore } from "@jiaoji/server";
import type { EventActivities, EventSignups, EventRosters } from "./types";

export function createEventRuntime(
  db: Db,
  clock = () => new Date(),
  objects: ObjectStore | undefined,
  chats: Conversations,
  signups: EventSignups,
  cardsOf: CardReader,
  rosters: EventRosters,
  activities?: EventActivities,
) {
  return { db, clock, objects, chats, signups, cardsOf, rosters, activities };
}

export type EventRuntime = ReturnType<typeof createEventRuntime>;
