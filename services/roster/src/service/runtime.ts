import type { Db } from "@jiaoji/db";
import type { RosterDeps } from "./types";

export function createRosterRuntime(
  db: Db,
  { events, signups, identity, onboarding, attempts, clock = () => new Date() }: RosterDeps,
) {
  return { db, events, signups, identity, onboarding, attempts, clock };
}

export type RosterRuntime = ReturnType<typeof createRosterRuntime>;
