import type { Db } from "@jiaoji/db";
import type { SignupEvents, SignupPublications, SignupRosters } from "./types";
import type { CardReader } from "@jiaoji/server";

export function createSignupRuntime(
  db: Db,
  {
    clock = () => new Date(),
    events,
    publications,
    rosters,
    cards: cardsOf,
  }: {
    clock?: () => Date;
    events: SignupEvents;
    publications: SignupPublications;
    rosters: SignupRosters;
    cards: CardReader;
  },
) {
  return { db, clock, events, publications, rosters, cardsOf };
}

export type SignupRuntime = ReturnType<typeof createSignupRuntime>;
