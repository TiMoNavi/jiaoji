/** signup 对其他服务开放的接口。其他服务不直接查它的表。 */
import type { InternalApi, SIGNUP_DIRECTORY, SIGNUP_INTERNAL } from "@jiaoji/schema";
import type { Transaction } from "./service/types";
import type { SignupService } from "./service";

export { createSignupService } from "./service";
export { eraseSignups, invalidateActivityAdmissions } from "./service/erasure";

function founders(
  service: SignupService,
): Pick<InternalApi<typeof SIGNUP_INTERNAL>, "found" | "drop"> {
  return {
    async found({ event_id, user_id }, tx?: Transaction) {
      await service.found(event_id, user_id, tx);
      return {};
    },
    async drop({ event_id }, tx?: Transaction) {
      await service.drop(event_id, tx);
      return {};
    },
  };
}

function admissions(
  service: SignupService,
): Pick<InternalApi<typeof SIGNUP_INTERNAL>, "admitPending" | "admit" | "join"> {
  return {
    async admitPending({ event_id }) {
      await service.admitPending(event_id);
      return {};
    },
    async admit({ event_id, user_id, duties }, tx?: Transaction) {
      await service.admit(user_id, event_id, duties, tx);
      return {};
    },
    join: ({ user_id, code }) => service.join(user_id, code),
  };
}

function directory(service: SignupService): InternalApi<typeof SIGNUP_DIRECTORY> {
  return {
    people: ({ code, user_id, scope_only }) => service.people(code, user_id, scope_only),
    members: async ({ event_id, user_id }) => ({ items: await service.members(user_id, event_id) }),
  };
}

export function createSignupApi(
  service: SignupService,
): InternalApi<typeof SIGNUP_INTERNAL & typeof SIGNUP_DIRECTORY> &
  Pick<SignupService, "fillWaitlist" | "noticeMembers" | "recheckAfterAnswers"> {
  return {
    fillWaitlist: service.fillWaitlist,
    recheckAfterAnswers: service.recheckAfterAnswers,
    noticeMembers: service.noticeMembers,
    ...directory(service),
    membership: async ({ event_id, user_id }, tx?: Transaction) => ({
      member: await service.membership(event_id, user_id, tx),
    }),
    memberships: async ({ user_id }) => ({ items: await service.memberships(user_id) }),
    roles: async ({ event_id, ids }) => ({ roles: await service.roles(event_id, ids) }),
    counts: async ({ event_ids }, tx?: Transaction) => ({
      items: await service.counts(event_ids, tx),
    }),
    organizers: async ({ event_id }) => ({ ids: await service.organizers(event_id) }),
    managers: async ({ event_id }) => ({ ids: await service.managers(event_id) }),
    ...founders(service),
    sharedEvent: async ({ a, b }) => ({ event_id: await service.sharedEvent(a, b) }),
    activeMembers: async ({ event_id }) => ({ ids: await service.activeIds(event_id) }),
    role: async ({ event_id, user_id }) => ({ role: await service.role(event_id, user_id) }),
    standing: async ({ event_id, user_id, verify_event }, tx?: Transaction) => ({
      standing: await service.standing(event_id, user_id, verify_event, tx),
    }),
    roster: async ({ event_id }, tx?: Transaction) => ({
      members: await service.roster(event_id, tx),
    }),
    matchEvent: async ({ user_id }) => ({ event_id: await service.matchEventId(user_id) }),
    currentEvent: async ({ user_id }) => ({ event_id: await service.currentEventId(user_id) }),
    report: ({ event_id }) => service.report(event_id),
    ...admissions(service),
  };
}
