import type { Db } from "@jiaoji/db";
import type { SignupEvents, SignupRosters } from "./types";
import type { CardReader } from "@jiaoji/server";

export function createSignupRuntime(
  db: Db,
  {
    clock = () => new Date(),
    events,
    rosters,
    cards: cardsOf,
  }: {
    clock?: () => Date;
    events: SignupEvents;
    rosters: SignupRosters;
    cards: CardReader;
  },
) {
  return { db, clock, events, rosters, cardsOf };
}

export type SignupRuntime = ReturnType<typeof createSignupRuntime>;
