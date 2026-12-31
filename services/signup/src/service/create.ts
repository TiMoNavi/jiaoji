import { createSignupRuntime, type SignupRuntime } from "./runtime";
import {
  counts,
  drop,
  found,
  membership,
  memberships,
  organizers,
  managers,
  role,
  roles,
  roster,
  sharedEvent,
  standing,
} from "./membership";
import { activeIds } from "./members";
import { currentEventId, matchEventId, report } from "./current";
import { admit, join, leave } from "./enrollment";
import { admitPending } from "./pending";
import { members, people, setDuties } from "./management";
import { requestAction, setMember, undo } from "./review";
import { finishReviews } from "./worker";
import { resumeWaitlist } from "./restore";
import { eraseParticipant } from "./erasure";
import { fillAfterChange, noticeMembers, recheckAfterAnswers } from "./queue";
import type { Db } from "@jiaoji/db";

function expose(runtime: SignupRuntime) {
  return {
    membership: membership.bind(null, runtime),
    memberships: memberships.bind(null, runtime),
    roles: roles.bind(null, runtime),
    counts: counts.bind(null, runtime),
    organizers: organizers.bind(null, runtime),
    managers: managers.bind(null, runtime),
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
    requestAction: requestAction.bind(null, runtime),
    undo: undo.bind(null, runtime),
    finishReviews: finishReviews.bind(null, runtime),
    resumeWaitlist: resumeWaitlist.bind(null, runtime),
    eraseParticipant: eraseParticipant.bind(null, runtime),
    fillWaitlist: fillAfterChange.bind(null, runtime),
    recheckAfterAnswers: recheckAfterAnswers.bind(null, runtime),
    noticeMembers,
    setDuties: setDuties.bind(null, runtime),
    people: people.bind(null, runtime),
  };
}

export type SignupService = ReturnType<typeof createSignupService>;

export function createSignupService(db: Db, options: Parameters<typeof createSignupRuntime>[1]) {
  return expose(createSignupRuntime(db, options));
}
