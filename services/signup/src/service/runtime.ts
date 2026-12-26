import type { Db } from "@jiaoji/db";
import type { SignupEvents, SignupPublications } from "./types";
import type { CardReader } from "@jiaoji/server";

export function createSignupRuntime(
  db: Db,
  {
    clock = () => new Date(),
    events,
    publications,
    cards: cardsOf,
  }: {
    clock?: () => Date;
    events: SignupEvents;
    publications: SignupPublications;
    cards: CardReader;
  },
) {
  return { db, clock, events, publications, cardsOf };
}

export type SignupRuntime = ReturnType<typeof createSignupRuntime>;
