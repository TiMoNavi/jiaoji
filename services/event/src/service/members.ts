import type { EventSignups, Transaction } from "./types";
import type { EventRole, Membership } from "@jiaoji/schema";
import { memberCan } from "@jiaoji/policy";

const NO_ONE = { active: 0, pending: 0, waitlisted: 0 };

export async function countsOf(signups: EventSignups, eventId: string, tx?: Transaction) {
  const { items } = await signups.counts({ event_ids: [eventId] }, tx);
  return items[0] ?? NO_ONE;
}

export const memberOf = async (
  signups: EventSignups,
  eventId: string,
  userId: string,
  tx?: Transaction,
) => (await signups.membership({ event_id: eventId, user_id: userId }, tx)).member;

/** 对外的身份：能管理活动的人按主办方对待 */
export const roleOf = (member: Membership): EventRole =>
  memberCan(member, "manage") ? "organizer" : "member";
