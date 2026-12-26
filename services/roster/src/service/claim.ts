import type { RosterRuntime } from "./runtime";
import { entries } from "../db";
import { and, eq, inArray, isNull, ne, or } from "drizzle-orm";
import type { RosterClaim, RosterClaimResult, RosterMethod, RosterPrefill } from "@jiaoji/schema";
import type { Duty, Entry } from "./types";
import { AppError } from "@jiaoji/server";
import { sha } from "./credentials";
import { claimedBy, eventByCode, settings } from "./access";
import { grant } from "./grant";

async function requestStudentApproval(
  runtime: RosterRuntime,
  eventId: string,
  userId: string,
  studentId: string,
) {
  const { db, clock } = runtime;

  // 学号同学之间都知道：只记下申请。找不找得到都回一样的话
  await db
    .update(entries)
    .set({ status: "awaiting", claimedBy: userId, claimedAt: clock() })
    .where(
      and(
        eq(entries.eventId, eventId),
        eq(entries.studentId, studentId),
        eq(entries.status, "unclaimed"),
      ),
    );
}

async function claimCandidate(
  runtime: RosterRuntime,
  eventId: string,
  userId: string,
  input: RosterClaim,
) {
  const { identity, db, attempts } = runtime;

  const here = and(eq(entries.eventId, eventId), ne(entries.status, "claimed"));
  let found: Entry | undefined;
  if (input.method === "phone" || input.method === "email") {
    const verified = await identity.verified({ user_id: userId });
    const digests = input.method === "phone" ? verified.phones : verified.emails;
    const column = input.method === "phone" ? entries.phoneDigest : entries.emailDigest;
    if (digests.length) {
      [found] = await db
        .select()
        .from(entries)
        .where(and(here, inArray(column, digests)));
    }
  } else {
    if (!(await attempts.take(`${eventId}:${userId}`))) {
      throw new AppError("rate_limited", "试的次数太多了，过一会儿再来");
    }
    const studentId = input.student_id ?? "";
    const secret = input.secret ?? "";
    if (input.method === "student") {
      await requestStudentApproval(runtime, eventId, userId, studentId);
      return "awaiting" as const;
    }
    const match =
      input.method === "link"
        ? eq(entries.linkDigest, sha(secret))
        : and(eq(entries.studentId, studentId), eq(entries.codeDigest, sha(secret.toUpperCase())));
    [found] = await db.select().from(entries).where(and(here, match));
  }
  return found;
}

/** 参与者进页面时看这场活动能用哪些方式核验 */
export async function lookup(runtime: RosterRuntime, code: string) {
  const event = await eventByCode(runtime, code);
  const config = await settings(runtime, event.id);
  return {
    event_id: event.id,
    title: event.title,
    methods: (config?.methods ?? []) as RosterMethod[],
  };
}

export async function claim(
  runtime: RosterRuntime,
  userId: string,
  input: RosterClaim,
): Promise<RosterClaimResult> {
  const event = await eventByCode(runtime, input.invite_code);
  const result = (state: RosterClaimResult["state"], entry?: Entry): RosterClaimResult => ({
    state,
    event_id: event.id,
    prefill: state === "claimed" && entry ? (entry.prefill as RosterPrefill) : null,
  });
  const config = await settings(runtime, event.id);
  if (!config?.methods.includes(input.method)) {
    throw new AppError("forbidden", "这场活动没有开这种核验方式");
  }
  const mine = await claimedBy(runtime, event.id, userId);
  if (mine) return result(mine.status === "claimed" ? "claimed" : "awaiting", mine);

  const found = await claimCandidate(runtime, event.id, userId, input);
  if (found === "awaiting") return result("awaiting");
  if (!found) return result("not_found");
  // 工作人员身份只认手机号和邮箱
  const strong = input.method === "phone" || input.method === "email";
  const duties = found.duties.filter(
    (duty): duty is Duty => strong || duty === "guest" || duty === "judge",
  );
  return (await grant(runtime, found, userId, duties))
    ? result("claimed", found)
    : result("not_found");
}

export async function mine(runtime: RosterRuntime, userId: string, eventId: string) {
  const entry = await claimedBy(runtime, eventId, userId);
  return {
    state: entry?.status ?? null,
    prefill: entry?.status === "claimed" ? (entry.prefill as RosterPrefill) : null,
  };
}

/** 本人改过、确认过的资料写进进场资料：只补空着的部分 */
export async function confirm(
  runtime: RosterRuntime,
  userId: string,
  eventId: string,
  prefill: RosterPrefill,
) {
  const { onboarding } = runtime;

  const entry = await claimedBy(runtime, eventId, userId);
  if (entry?.status !== "claimed") throw new AppError("not_found", "名单里没有你的资料");
  const stored = (await onboarding.onboarding({ user_id: userId }))
    .profile as Partial<RosterPrefill> | null;
  const keep = <T extends string | string[]>(old: T | undefined, next: T) =>
    old && old.length ? old : next;
  await onboarding.saveOnboarding({
    user_id: userId,
    data: {
      name: keep(stored?.name, prefill.name),
      role: keep(stored?.role, prefill.role),
      skills: keep(stored?.skills, prefill.skills),
      interests: keep(stored?.interests, prefill.interests),
      material: keep(stored?.material, prefill.material),
    },
  });
}

/** 活动结束 30 天后，没人认领的行删掉 */
export async function sweep(runtime: RosterRuntime) {
  const { db, events, clock } = runtime;

  const ids = await db.selectDistinct({ eventId: entries.eventId }).from(entries);
  for (const { eventId } of ids) {
    const { event } = await events.brief({ event_id: eventId });
    const ended = event?.ends_at ? Date.parse(event.ends_at) : null;
    if (ended === null || clock().getTime() - ended < 30 * 24 * 3600 * 1000) continue;
    await db
      .delete(entries)
      .where(
        and(
          eq(entries.eventId, eventId),
          or(ne(entries.status, "claimed"), isNull(entries.claimedBy)),
        ),
      );
  }
}
