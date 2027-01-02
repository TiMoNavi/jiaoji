import type { Db } from "@jiaoji/db";
import type { CardReader } from "@jiaoji/server";
import type { ActivityEvents, ActivityFiles, ActivitySignups } from "./types";

export function createActivityRuntime(
  db: Db,
  clock: () => Date,
  cards: CardReader,
  signups: ActivitySignups,
  events: ActivityEvents,
  files?: ActivityFiles,
) {
  return { db, clock, cards, signups, events, files };
}

export type ActivityRuntime = ReturnType<typeof createActivityRuntime>;
