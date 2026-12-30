/** signup 对其他服务开放的接口。其他服务不直接查它的表。 */
import { outbox, type Db } from "@jiaoji/db";
import { outboxMessage } from "@jiaoji/schema";
import type { InternalApi, SIGNUP_DIRECTORY, SIGNUP_INTERNAL } from "@jiaoji/schema";
import { and, eq, ne, sql } from "drizzle-orm";
import { eventMembers } from "./db";
import type { Transaction } from "./service/types";
import type { SignupService } from "./service";

export { createSignupService } from "./service";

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

export function createSignupApi(
  service: SignupService,
): InternalApi<typeof SIGNUP_INTERNAL & typeof SIGNUP_DIRECTORY> {
  return {
    people: ({ code, user_id }) => service.people(code, user_id),
    members: async ({ event_id, user_id }) => ({ items: await service.members(user_id, event_id) }),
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
    async admitPending({ event_id }) {
      await service.admitPending(event_id);
      return {};
    },
    async admit({ event_id, user_id, duties }, tx?: Transaction) {
      await service.admit(user_id, event_id, duties, tx);
      return {};
    },
    join: async ({ user_id, code }) => ({ state: (await service.join(user_id, code)).state }),
  };
}

/** 账号注销：参加别人活动的记录删掉。自己主办的活动不随账号删除（13 第 12 节，待定） */
export async function eraseSignups(db: Pick<Db, "delete" | "insert">, userId: string) {
  const affected = await db
    .delete(eventMembers)
    .where(and(eq(eventMembers.userId, userId), ne(eventMembers.role, "organizer")))
    .returning({ event_id: eventMembers.eventId });
  const changes = affected.map(({ event_id }) =>
    outboxMessage("event.duties.changed", event_id, { event_id }),
  );
  if (changes.length) await db.insert(outbox).values(changes);
}

/** 与板块清理同一事务。主办关系保留，只让注销前已打开的表单失效。 */
export async function invalidateActivityAdmissions(tx: Transaction, userId: string) {
  await eraseSignups(tx, userId);
  await tx
    .update(eventMembers)
    .set({ admissionId: sql`gen_random_uuid()` })
    .where(and(eq(eventMembers.userId, userId), eq(eventMembers.role, "organizer")));
}
