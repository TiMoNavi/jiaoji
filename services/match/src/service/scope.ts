import {
  matchCardText,
  matchPersonCard,
  type EventContext,
  type PersonBrief,
} from "@jiaoji/schema";
import { photoForBrief } from "./brief-view";
import { spokenTime } from "@jiaoji/server";
import { matchContext, type MatchCard, type MatchContext } from "../types";
import { allowedCard, modelText } from "../verify";
import { MatchError } from "./results";
import type { MatchRuntime } from "./runtime";
import type { FindScope, Owner } from "./types";

/** 每次按当前读者的权限重取，再限定范围。个人主页仍然可见不代表仍允许推荐。 */
export async function scoped(
  runtime: MatchRuntime,
  eventId: string,
  viewerId: string,
  scope: FindScope,
  context?: MatchContext,
) {
  const { data } = runtime;
  const current = new Map<string, MatchCard>();
  for (const card of await data.members(eventId, viewerId)) {
    if (card.userId === viewerId) continue;
    const safe = allowedCard(card, { context });
    if (safe) current.set(card.userId, safe);
  }
  const everyone = [...current.values()];
  if (scope === "all") return everyone;
  const ids = await data.pool(eventId, scope);
  const board = scope === "checked_in" ? "签到" : "组队";
  if (!ids) throw new MatchError(`这场活动没有开${board}，不能按这个范围找，可以改成全场`);
  const allowed = new Set(ids);
  const cards = everyone.filter((card) => allowed.has(card.userId));
  if (!cards.length) throw new MatchError("这个范围里暂时没有可以推荐的人，可以改成全场");
  return cards;
}

export async function eventOf(
  runtime: MatchRuntime,
  owner: { userId: string; conversationId?: string; eventId?: string },
) {
  const eventId = await runtime.options.resolveEvent(owner);
  if (!eventId) throw new MatchError("这个对话没有关联的活动，无法找人");
  return eventId;
}

export async function currentEvent(runtime: MatchRuntime, owner: Owner) {
  const eventId = await eventOf(runtime, owner);
  const read = runtime.options.eventContext;
  if (!read) return { eventId, event: null, context: undefined };
  const event = await read(eventId);
  // 老的本地样例只提供展示摘要，没有活动编号或活动类型。
  if (event && !event.id && !event.profile.kind) return { eventId, event, context: undefined };
  if (!event || event.id !== eventId) throw new MatchError("找不到当前活动信息，请重新进入活动");
  return { eventId, event, context: matchContext(event) };
}

/** null 表示没有已发布的画像。本人关闭被推荐或没有可引事实时，仍可拿空卡主动找人。 */
export async function dialogueFor(runtime: MatchRuntime, owner: Owner) {
  const active = await currentEvent(runtime, owner);
  const { eventId, context } = active;
  const mine = await runtime.data.ownCard(eventId, owner.userId);
  if (context && (!mine || mine.eventId !== eventId || mine.userId !== owner.userId)) {
    throw new MatchError("请先完善并发布我的画像，再回来找人");
  }
  const asker = mine?.userId === owner.userId ? allowedCard(mine, { context }) : undefined;
  return { ...active, asker };
}

export function phaseFields(context?: MatchContext) {
  if (!context) return {};
  const phase = context.phase;
  return {
    template_id: context.template,
    current_phase: phase?.id,
    phase_label: phase && modelText(phase.label, context),
    phase_goal: phase && modelText(phase.goal, context),
    phase_gap: context.phaseGap,
    phase_version: context.phaseVersion,
  };
}

export function eventBrief(event: EventContext | null, context?: MatchContext) {
  if (!event) return null;
  const text = (line: string) => modelText(line, context);
  return {
    title: text(event.title),
    description: text(event.description),
    starts_at: event.starts_at && spokenTime(event.starts_at),
    ends_at: event.ends_at && spokenTime(event.ends_at),
    audience: text(event.profile.audience),
    match_goals: event.profile.match_goals.map(text).filter(Boolean),
    ...phaseFields(context),
  };
}

export async function briefOf(
  runtime: MatchRuntime,
  eventId: string,
  viewerId: string,
  userId: string,
  extra: Partial<PersonBrief> = {},
  view: "none" | "about" | "full" = "about",
  context?: MatchContext,
): Promise<PersonBrief | null> {
  const profile = await runtime.data.profile(eventId, viewerId, userId, view);
  if (!profile || profile.id !== userId) return null;
  const text = (line: string) => modelText(matchCardText(line), context);
  const simple = view === "about" && runtime.options.delivery;
  // 只有受本场授权约束的简卡沿用发布名。普通工具不从界面专用页面反取任何字段。
  const displayName = simple && profile.page ? profile.page.owner.displayName : profile.name;
  const name = text(displayName) || "本场成员";
  const tagline = text(profile.tagline ?? "");
  const media =
    simple && profile.page
      ? photoForBrief(
          name,
          eventId,
          profile.page.meta.publishedNo,
          matchPersonCard(profile.page, []).avatar,
        )
      : { page: profile.page };
  return {
    id: profile.id,
    name,
    ...(media.page ? media : {}),
    ...(!simple && profile.handle ? { handle: profile.handle } : {}),
    tagline: tagline.length <= 120 ? tagline : "",
    tags: (profile.tags ?? [])
      .map(text)
      .filter((tag) => tag && tag.length <= 20)
      .slice(0, simple ? 3 : 5),
    ...extra,
    ...(simple && simple.briefFields(userId)),
  };
}
