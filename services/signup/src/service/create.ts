import { createSignupRuntime, type SignupRuntime } from "./runtime";
import {
  counts,
  drop,
  found,
  membership,
  memberships,
  organizers,
  role,
  roles,
  roster,
  sharedEvent,
  standing,
} from "./membership";
import { activeIds } from "./members";
import { currentEventId, matchEventId, report } from "./current";
import { admit, admitPending, join, leave } from "./enrollment";
import { members, people, setDuties, setMember } from "./management";
import type { Db } from "@jiaoji/db";
import type { SignupEvents, SignupPublications } from "./types";
import type { CardReader } from "@jiaoji/server";

function expose(runtime: SignupRuntime) {
  return {
    membership: membership.bind(null, runtime),
    memberships: memberships.bind(null, runtime),
    roles: roles.bind(null, runtime),
    counts: counts.bind(null, runtime),
    organizers: organizers.bind(null, runtime),
    found: found.bind(null, runtime),
    drop: drop.bind(null, runtime),
    sharedEvent: sharedEvent.bind(null, runtime),
    activeIds: activeIds.bind(null, runtime),
    role: role.bind(null, runtime),
    standing: standing.bind(null, runtime),
    roster: roster.bind(null, runtime),
    currentEventId: currentEventId.bind(null, runtime),
    matchEventId: matchEventId.bind(null, runtime),
    report: report.bind(null, runtime),
    admit: admit.bind(null, runtime),
    join: join.bind(null, runtime),
    admitPending: admitPending.bind(null, runtime),
    leave: leave.bind(null, runtime),
    members: members.bind(null, runtime),
    setMember: setMember.bind(null, runtime),
    setDuties: setDuties.bind(null, runtime),
    people: people.bind(null, runtime),
  };
}

export type SignupService = ReturnType<typeof createSignupService>;

export function createSignupService(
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
  return expose(createSignupRuntime(db, { clock, events, publications, cards: cardsOf }));
}
