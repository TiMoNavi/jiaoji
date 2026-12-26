import type { MatchRuntime } from "./runtime";
import type { FindScope } from "./types";
import { indexFor } from "./sessions";
import { MatchError } from "./results";
import { RecallIndex } from "../recall";
import { spokenTime } from "@jiaoji/server";
import type { PersonBrief } from "@jiaoji/schema";
import { clip } from "./text";
import { redactForModel } from "../safety";
import type { CardFact, MatchCard } from "../types";
import { extractJson } from "../json";

/** 只在某个范围里找。范围随时在变，不缓存 */
export async function scoped(
  runtime: MatchRuntime,
  eventId: string,
  viewerId: string,
  scope: FindScope,
) {
  const { data } = runtime;

  const everyone = await indexFor(runtime, eventId, viewerId);
  if (scope === "all") return everyone;
  const ids = await data.pool(eventId, scope);
  const board = scope === "checked_in" ? "签到" : "组队";
  if (!ids) throw new MatchError(`这场活动没有开${board}，不能按这个范围找，可以改成全场`);
  const allowed = new Set(ids);
  const cards = everyone.cards.filter((card) => allowed.has(card.userId));
  if (!cards.length) throw new MatchError("这个范围里暂时没有可以推荐的人，可以改成全场");
  return { cards, index: new RecallIndex(cards) };
}

export async function eventOf(
  runtime: MatchRuntime,
  owner: { userId: string; conversationId?: string },
) {
  const { options } = runtime;

  const eventId = await options.resolveEvent(owner);
  if (!eventId) throw new MatchError("这个对话没有关联的活动，无法找人");
  return eventId;
}

export async function eventBrief(runtime: MatchRuntime, eventId: string) {
  const { options, now } = runtime;

  const event = await options.eventContext?.(eventId);
  if (!event) return null;
  const at = now();
  return {
    title: event.title,
    description: event.description,
    starts_at: event.starts_at && spokenTime(event.starts_at),
    ends_at: event.ends_at && spokenTime(event.ends_at),
    audience: event.profile.audience,
    match_goals: event.profile.match_goals,
    current_phase: event.profile.phases.find(
      (phase) =>
        (!phase.starts_at || Date.parse(phase.starts_at) <= at) &&
        (!phase.until || Date.parse(phase.until) > at),
    )?.goal,
  };
}

export async function briefOf(
  runtime: MatchRuntime,
  eventId: string,
  viewerId: string,
  userId: string,
  extra: Partial<PersonBrief> = {},
  view: "none" | "about" | "full" = "about",
): Promise<PersonBrief | null> {
  const { data } = runtime;

  const profile = await data.profile(eventId, viewerId, userId, view);
  if (!profile) return null;
  return {
    id: profile.id,
    name: profile.name,
    ...(profile.page ? { page: profile.page } : {}),
    ...(profile.handle ? { handle: profile.handle } : {}),
    tagline: clip(redactForModel(profile.tagline ?? ""), 120),
    tags: (profile.tags ?? []).slice(0, 5),
    ...extra,
  };
}

/** 把自我介绍拆成匹配卡事实；只拆写到的，不补充 */
export async function askerFromIntro(
  runtime: MatchRuntime,
  intro: string,
): Promise<MatchCard | undefined> {
  const { chat } = runtime;

  const { content } = await chat({
    model: "deepseek-flash",
    thinking: false,
    maxTokens: 1500,
    label: "自我介绍",
    user: `把下面这段自我介绍拆成几条事实，只输出 JSON 数组：[{"role":"offer|interest|identity|style","text":"…"}]。
role：offer=会做什么/擅长什么；interest=兴趣爱好、关心的话题；identity=身份、背景（学校、专业、行业）；style=做事风格、性格。
只拆资料里写到的，不要补充；每条一句话，不超过 40 字。
<intro>${redactForModel(intro)}</intro>`,
  });
  const roles = new Set(["offer", "interest", "identity", "style"]);
  const facts: CardFact[] = extractJson<{ role?: string; text?: string }[]>(content).flatMap(
    (item, i) =>
      item.text && roles.has(String(item.role))
        ? [
            {
              id: `me_${i}`,
              role: item.role as CardFact["role"],
              block: "intro",
              text: String(item.text),
            },
          ]
        : [],
  );
  return facts.length > 0 ? { userId: "me", eventId: "", facts } : undefined;
}
