import { randomUUID } from "node:crypto";
import type { PersonBrief } from "@jiaoji/schema";
import { spokenTime } from "@jiaoji/server";
import { find, type MatchModels } from "../pipeline";
import { present, summaryLine, type Presentation } from "../present";
import { hybridRecall, RecallIndex } from "../recall";
import { matchesPrimary } from "../score";
import type { Archetype, MatchCard, MatchContext } from "../types";
import { modelText } from "../verify";
import { rememberSelection } from "./find-history";
import { MatchError } from "./results";
import { startPresentation, type MatchRuntime } from "./runtime";
import { briefOf, currentEvent, dialogueFor, eventBrief, phaseFields, scoped } from "./scope";
import { ledgerFor, sessionKey } from "./sessions";
import { clip } from "./text";
import type { FindScope, Owner, SessionState } from "./types";

function excludingPast(runtime: MatchRuntime, state: SessionState): MatchModels {
  const { models } = runtime;

  // 让意图里带上排除名单，召回就不会再返回这些人
  const wrapped: MatchModels = {
    ...models,
    async understand(q, context) {
      const result = await models.understand(q, context);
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
  active: Awaited<ReturnType<typeof dialogueFor>>,
  state: SessionState,
  args: SearchArgs,
) {
  const { eventId, context, asker } = active;
  const pool = await scoped(runtime, eventId, owner.userId, args.scope ?? "all", context);
  const cards = (await runtime.options.delivery?.filter(pool, args.query)) ?? pool;
  const query = [args.query, ...state.hints.map((h) => `（用户反馈：${h}）`)].join("\n");
  state.hints = [];
  // 历史自述与临时输入不具备画像发布和引用授权。
  delete state.asker;
  const at = runtime.now();
  const result = await find({
    askerId: owner.userId,
    asker,
    context,
    query,
    models: excludingPast(runtime, state),
    recall: hybridRecall(cards, new RecallIndex(cards)),
    ledger: ledgerFor(runtime, at),
    now: at,
    random: runtime.random,
  });
  return { cards, query, result };
}

function recommendationText(angle: Archetype, written: Presentation, context?: MatchContext) {
  const text = (line: string, max: number) => clip(modelText(line, context), max);
  return {
    angle: text(angle.label, 30),
    fit: written.fit,
    reason: text(written.headline, 200),
    ...(written.source === "model" && written.evidence[0]
      ? { evidence: text(written.evidence[0].quote, 200) }
      : {}),
    ...(written.caveat ? { note: text(written.caveat, 120) } : {}),
    ...(written.opener ? { opener: text(written.opener, 120) } : {}),
  };
}

async function writePicks(runtime: MatchRuntime, selection: Selection) {
  const { owner, eventId, context, cards, asker, query, result } = selection;
  const angles = new Map(result.angles.map((angle) => [angle.id, angle]));
  const byId = new Map(cards.map((card) => [card.userId, card]));
  const presenter = startPresentation(runtime);
  const written = await Promise.all(
    result.picks.map(async (pick) => {
      const card = byId.get(pick.userId);
      const angle = angles.get(pick.angle);
      if (!card || !angle) return undefined;
      const presentation = await present(presenter, {
        context,
        query,
        intent: result.intent,
        pick,
        angle,
        card,
        asker,
      });
      const extra = recommendationText(angle, presentation, context);
      const brief = await briefOf(
        runtime,
        eventId,
        owner.userId,
        pick.userId,
        extra,
        "about",
        context,
      );
      return brief ? { brief, pick, angle } : undefined;
    }),
  );
  return written.filter((item): item is NonNullable<typeof item> => item !== undefined);
}

async function confirmed(runtime: MatchRuntime, written: MatchItem[], intent: string) {
  const policy = runtime.options.delivery;
  if (!policy) return written;
  const byId = new Map(written.map((item) => [item.brief.id, item]));
  const verified = await policy.confirm(
    written.map((item) => item.brief),
    intent,
  );
  return verified.map((brief) => ({ ...byId.get(brief.id)!, brief }));
}

function searchResponse(
  event: EventSummary,
  cards: MatchCard[],
  runId: ReturnType<typeof randomUUID>,
  result: Matched,
  items: MatchItem[],
) {
  const picks = items.map((item) => item.pick);
  const solved = matchesPrimary(picks, result.angles);
  const retry = result.metrics.supplementUnavailable
    ? "部分补充人选暂时无法核对，请稍后重试。"
    : "";
  return {
    status: items.length > 0 ? ("ok" as const) : ("empty" as const),
    event,
    matchable_profile_count: cards.length,
    ...(items.length === 0
      ? {
          empty_reason:
            retry ||
            (cards.length === 0
              ? "本场没有可供 AI 推荐的画像。这表示缺少已发布且同意参与推荐的可见画像，不代表活动无人报名。报名人数和名单以活动页面为准。"
              : "本次需求没有找到合适画像，不代表活动无人报名。可以放宽条件或浏览本场可推荐画像。"),
        }
      : {}),
    run_id: runId,
    solved,
    summary: retry + summaryLine(picks, solved),
    people: items.map((x) => x.brief),
  };
}

/** 活动信息里的已入场人数与可推荐人数是两个独立数字。 */
export async function eventInfo(runtime: MatchRuntime, owner: Owner, peopleEnabled = true) {
  const { eventId, event, context } = await currentEvent(runtime, owner);
  if (!event) throw new MatchError("找不到当前活动信息");
  const cards = peopleEnabled ? await scoped(runtime, eventId, owner.userId, "all", context) : [];
  const fields = phaseFields(context);
  if (!peopleEnabled) delete fields.phase_goal;
  return {
    title: modelText(event.title, context),
    description: modelText(event.description, context),
    ...(event.starts_at ? { starts_at: spokenTime(event.starts_at) } : {}),
    ...(event.ends_at ? { ends_at: spokenTime(event.ends_at) } : {}),
    ...(event.location ? { location: modelText(event.location, context) } : {}),
    registered_count: event.registered_count ?? 0,
    ...(peopleEnabled ? { discoverable_count: cards.length } : {}),
    ...fields,
  };
}

export async function findPeople(runtime: MatchRuntime, owner: Owner, args: SearchArgs) {
  const active = await dialogueFor(runtime, owner);
  const event = eventBrief(active.event, active.context);
  const state = await runtime.sessions.get(sessionKey(owner));
  const runId = randomUUID();
  const { cards, query, result } = await runSearch(runtime, owner, active, state, args);
  if (result.status === "clarify") {
    await runtime.sessions.set(sessionKey(owner), state);
    return {
      status: "clarify" as const,
      event,
      question: modelText(result.question, active.context) || "想聊哪方面的话题？",
      run_id: runId,
      solved: false,
      summary: "",
      people: [] as PersonBrief[],
    };
  }
  const written = await writePicks(runtime, { ...active, owner, cards, query, result });
  const items = await confirmed(runtime, written, args.query);
  rememberSelection(state, runId, args.query, result, items);
  await runtime.sessions.set(sessionKey(owner), state);
  return searchResponse(event, cards, runId, result, items);
}

const browseMeaning =
  "total 只统计本场画像可见且同意参与推荐的成员。标签和文字只调整顺序，报名人数另计。";

export async function browse(
  runtime: MatchRuntime,
  owner: Owner,
  args: { tag?: string; text?: string; limit: number; offset: number },
) {
  const active = await dialogueFor(runtime, owner);
  const { eventId, context } = active;
  const cards = await scoped(runtime, eventId, owner.userId, "all", context);
  if (runtime.options.delivery) {
    const current = await runtime.options.delivery.browse(cards, args);
    return {
      event: eventBrief(active.event, context),
      ...current,
      meaning: browseMeaning,
    };
  }
  const briefs = await Promise.all(
    cards.map((card) => briefOf(runtime, eventId, owner.userId, card.userId, {}, "none", context)),
  );
  const text = args.text?.trim().toLowerCase();
  const priority = (brief: PersonBrief) => {
    const about = [brief.name, brief.tagline, ...brief.tags].join(" ").toLowerCase();
    return (
      Number(Boolean(args.tag && brief.tags.includes(args.tag))) +
      Number(Boolean(text && about.includes(text)))
    );
  };
  const matched = briefs
    .filter((brief): brief is PersonBrief => brief !== null)
    .sort((a, b) => priority(b) - priority(a));
  return {
    event: eventBrief(active.event, context),
    total: matched.length,
    meaning: browseMeaning,
    people: matched.slice(args.offset, args.offset + args.limit),
  };
}

export type Matched = Exclude<Awaited<ReturnType<typeof find>>, { status: "clarify" }>;
type SearchArgs = { query: string; about_me?: string; scope?: FindScope };
export type MatchItem = { brief: PersonBrief; pick: Matched["picks"][number]; angle: Archetype };
type EventSummary = ReturnType<typeof eventBrief>;
type Selection = {
  owner: Owner;
  eventId: string;
  context?: MatchContext;
  cards: MatchCard[];
  asker?: MatchCard;
  query: string;
  result: Matched;
};
