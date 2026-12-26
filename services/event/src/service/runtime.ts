import type { Db } from "@jiaoji/db";
import type { CardReader, Conversations, ObjectStore } from "@jiaoji/server";
import type { EventSignups, EventRosters } from "./types";

export function createEventRuntime(
  db: Db,
  clock = () => new Date(),
  objects: ObjectStore | undefined,
  chats: Conversations,
  signups: EventSignups,
  cardsOf: CardReader,
  rosters: EventRosters,
) {
  return { db, clock, objects, chats, signups, cardsOf, rosters };
}

export type EventRuntime = ReturnType<typeof createEventRuntime>;
