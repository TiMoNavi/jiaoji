/** 署名仅对这一份作品或队伍的当前成员有效。每人只可变更本次入场的本人记录。 */
import { Uuid, type Person, type PosterPerson } from "@jiaoji/schema";
import { AppError, redactContacts } from "@jiaoji/server";
import { z } from "zod";
import type { ModuleContext } from "../framework";
import { isUpcoming } from "../opening";

type Current = Pick<ModuleContext<unknown, unknown>, "actor" | "admissions" | "posterIdentity">;
export type Credit = {
  members: string[];
  admissions?: Record<string, string>;
  posterAdmissions?: Record<string, string>;
};

export const expected = z.strictObject({ expected_user_id: Uuid.optional() });
export const consent = expected.extend({ consent: z.boolean() });

export function confirmSelf(context: Current, item: Credit, expectedId?: string) {
  const { userId } = context.actor;
  if (expectedId && expectedId.toLowerCase() !== userId)
    throw new AppError("forbidden", "登录账号已变化，请刷新后再确认");
  const admission = context.admissions.get(userId);
  if (!admission || !item.members.includes(userId) || item.admissions?.[userId] !== admission)
    throw new AppError("forbidden", "请核对本次入场和本人署名后重试");
  return { userId, admission };
}

export function posterChange(context: Current, item: Credit, input: z.infer<typeof consent>) {
  const { userId, admission } = confirmSelf(context, item, input.expected_user_id);
  const posterAdmissions = { ...item.posterAdmissions };
  if (input.consent) posterAdmissions[userId] = admission;
  else delete posterAdmissions[userId];
  return posterAdmissions;
}

export function namesForPoster(
  context: Current & { config: unknown; now: Date },
  item: Credit,
  people: Person[],
  eligibleReader: boolean,
): PosterPerson[] {
  if (context.actor.purpose) return [];
  const { userId, participant } = context.actor;
  const currentMember = (id: string) => {
    const current = context.admissions.get(id);
    return current && item.members.includes(id) && item.admissions?.[id] === current;
  };
  const canPrint =
    eligibleReader &&
    participant &&
    currentMember(userId) &&
    !isUpcoming(context.config, context.now);
  return people.flatMap(({ user_id: id, display_name: name }) => {
    if (!currentMember(id) || item.posterAdmissions?.[id] !== context.admissions.get(id)) return [];
    if (!name.trim() || name === "已注销" || redactContacts(name).text !== name) return [];
    const account = context.posterIdentity?.(id);
    if (!account) return [];
    return [
      {
        user_id: id,
        display_name: name,
        ...(canPrint && account.avatarUrl ? { avatar_url: account.avatarUrl } : {}),
      },
    ];
  });
}
