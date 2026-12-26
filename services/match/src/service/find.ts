import type { MatchRuntime } from "./runtime";
import type { FindScope, Owner, SessionState } from "./types";
import { askerFromIntro, briefOf, eventBrief, eventOf, scoped } from "./scope";
import { find, type MatchModels } from "../pipeline";
import { randomUUID } from "node:crypto";
import { hybridRecall } from "../recall";
import { indexFor, ledgerFor, sessionKey } from "./sessions";
import { present, summaryLine, type Presentation } from "../present";
import { clip } from "./text";
import type { Archetype, MatchCard } from "../types";
import { MatchError } from "./results";
import { spokenTime } from "@jiaoji/server";
import type { PersonBrief } from "@jiaoji/schema";
import { rememberSelection } from "./find-history";

async function prepareSearch(
  runtime: MatchRuntime,
  owner: Owner,
  eventId: string,
  state: SessionState,
  args: SearchArgs,
) {
  const { now, data } = runtime;

  const at = now();
  const { cards, index } = await scoped(runtime, eventId, owner.userId, args.scope ?? "all");
  let asker = (await data.ownCard(eventId, owner.userId)) ?? state.asker;
  if (!asker && args.about_me?.trim()) {
    asker = await askerFromIntro(runtime, args.about_me).catch(() => undefined);
    if (asker) state.asker = asker;
  }
  const query = [args.query, ...state.hints.map((h) => `（用户反馈：${h}）`)].join("\n");
  state.hints = [];
  return { at, cards, index, asker, query };
}

function excludingPast(runtime: MatchRuntime, state: SessionState): MatchModels {
  const { models } = runtime;

  // 让意图里带上排除名单，召回就不会再返回这些人
  const wrapped: MatchModels = {
    ...models,
    async understand(q) {
      const result = await models.understand(q);
      return result.status === "ok"
        ? {
            status: "ok",
            intent: { ...result.intent, exclude: [...state.known, ...state.skipped] },
          }
        : result;
    },
  };
  return wrapped;
}

async function runSearch(
  runtime: MatchRuntime,
  owner: Owner,
  eventId: string,
  state: SessionState,
  args: SearchArgs,
) {
  const { options, random } = runtime;

  const { at, cards, index, asker, query } = await prepareSearch(
    runtime,
    owner,
    eventId,
    state,
    args,
  );
  const wrapped = excludingPast(runtime, state);
  const runId = randomUUID();
  const result = await find({
    askerId: owner.userId,
    ...(asker ? { asker } : {}),
    query,
    models: wrapped,
    recall: hybridRecall(cards, index, { limit: options.recallLimit ?? 50 }),
    ledger: ledgerFor(runtime, at),
    now: at,
    maxCandidates: options.recallLimit ?? 50,
    random,
  });
  return { runId, cards, asker, query, result };
}

async function writePicks(
  runtime: MatchRuntime,
  { owner, eventId, cards, asker, query, result }: Selection,
) {
  const { presenter } = runtime;

  const angles = new Map(result.angles.map((a) => [a.id, a]));
  const byId = new Map(cards.map((c) => [c.userId, c]));
  const written = await Promise.all(
    result.picks.map(async (pick) => {
      const card = byId.get(pick.userId);
      const angle = angles.get(pick.angle);
      if (!card || !angle) return undefined;
      const p: Presentation = await present(presenter, {
        query,
        intent: result.intent,
        pick,
        angle,
        card,
        ...(asker ? { asker } : {}),
      });
      const brief = await briefOf(runtime, eventId, owner.userId, pick.userId, {
        angle: clip(angle.label, 30),
        fit: pick.fit,
        reason: clip(p.headline, 200),
        ...(p.source === "model" && p.evidence[0]
          ? { evidence: clip(p.evidence[0].quote, 200) }
          : {}),
        ...(p.caveat ? { note: clip(p.caveat, 120) } : {}),
        ...(p.opener ? { opener: clip(p.opener, 120) } : {}),
      });
      return brief ? { brief, pick, angle } : undefined;
    }),
  );
  const items = written.filter((x): x is NonNullable<typeof x> => x !== undefined);
  return items;
}

function searchResponse(
  event: EventSummary,
  cards: MatchCard[],
  runId: ReturnType<typeof randomUUID>,
  result: Matched,
  items: MatchItem[],
) {
  return {
    status: items.length > 0 ? ("ok" as const) : ("empty" as const),
    event,
    matchable_profile_count: cards.length,
    ...(items.length === 0
      ? {
          empty_reason:
            cards.length === 0
              ? "本场没有可供 AI 推荐的画像。这表示缺少已发布且同意参与推荐的可见画像，不代表活动无人报名。报名人数和名单以活动页面为准。"
              : "本次需求没有找到合适画像，不代表活动无人报名。可以放宽条件或浏览本场可推荐画像。",
        }
      : {}),
    run_id: runId,
    solved: result.solved,
    summary: summaryLine(items.map((x) => ({ fit: x.pick.fit }))),
    people: items.map((x) => x.brief),
  };
}

/** 当前活动事实与可推荐画像统计，供事实问答使用 */
export async function eventInfo(runtime: MatchRuntime, owner: Owner) {
  const { options, data } = runtime;

  const eventId = await eventOf(runtime, owner);
  const event = await options.eventContext?.(eventId);
  if (!event) throw new MatchError("找不到当前活动信息");
  // 事实统计读实时权限裁剪后的成员数据，不能复用找人索引的 60 秒缓存。
  const cards = await data.members(eventId, owner.userId);
  return {
    title: event.title,
    description: event.description,
    ...(event.starts_at ? { starts_at: spokenTime(event.starts_at) } : {}),
    ...(event.ends_at ? { ends_at: spokenTime(event.ends_at) } : {}),
    ...(event.location ? { location: event.location } : {}),
    registered_count: event.registered_count ?? 0,
    discoverable_count: cards.length,
  };
}

/** 找人：整条流水线，并生成人物简卡（由工具层推到对话里） */
export async function findPeople(
  runtime: MatchRuntime,
  owner: Owner,
  args: { query: string; about_me?: string; scope?: FindScope },
) {
  const { sessions } = runtime;

  const eventId = await eventOf(runtime, owner);
  const event = await eventBrief(runtime, eventId);
  const state = await sessions.get(sessionKey(owner));
  const { runId, cards, asker, query, result } = await runSearch(
    runtime,
    owner,
    eventId,
    state,
    args,
  );
  if (result.status === "clarify") {
    await sessions.set(sessionKey(owner), state);
    return {
      status: "clarify" as const,
      event,
      question: result.question,
      run_id: runId,
      solved: false,
      summary: "",
      people: [] as PersonBrief[],
    };
  }
  const items = await writePicks(runtime, { owner, eventId, cards, asker, query, result });
  rememberSelection(state, runId, args.query, result, items);
  await sessions.set(sessionKey(owner), state);
  return searchResponse(event, cards, runId, result, items);
}

/** 浏览本场成员的简卡（兜底列表） */
export async function browse(
  runtime: MatchRuntime,
  owner: Owner,
  args: { tag?: string; text?: string; limit: number; offset: number },
) {
  const eventId = await eventOf(runtime, owner);
  const event = await eventBrief(runtime, eventId);
  const { cards } = await indexFor(runtime, eventId, owner.userId);
  const all = (
    await Promise.all(
      cards.map((card) => briefOf(runtime, eventId, owner.userId, card.userId, {}, "none")),
    )
  ).filter((b): b is PersonBrief => b !== null);
  const text = args.text?.trim().toLowerCase();
  const matched = all.filter(
    (b) =>
      (!args.tag || b.tags.includes(args.tag)) &&
      (!text || `${b.name} ${b.tagline} ${b.tags.join(" ")}`.toLowerCase().includes(text)),
  );
  return {
    event,
    total: matched.length,
    meaning: "total 只统计有可见画像且同意参与推荐的成员，不是活动报名人数。",
    people: matched.slice(args.offset, args.offset + args.limit),
  };
}

export type Matched = Exclude<Awaited<ReturnType<typeof find>>, { status: "clarify" }>;

type SearchArgs = { query: string; about_me?: string; scope?: FindScope };

export type MatchItem = { brief: PersonBrief; pick: Matched["picks"][number]; angle: Archetype };

type EventSummary = Awaited<ReturnType<typeof eventBrief>>;

type Selection = {
  owner: Owner;
  eventId: string;
  cards: MatchCard[];
  asker: MatchCard | undefined;
  query: string;
  result: Matched;
};
