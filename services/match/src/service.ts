/**
 * 找人服务（任务 41）：把流水线接到主链路。工具（tools.ts）和 REST（routes.ts）都经过这里。
 *
 * 取数、会话状态和模型都从外部注入：
 * - `MatchData`：本场成员的匹配卡、简卡信息。线上由 21 的 ProfileRead + policy 实现，
 *   返回的一定是**对读者可见、允许引用**的事实；这里不再做权限判断，也读不到联系方式；
 * - `MatchSessions`：每个对话里的状态（已认识、换一个、出现过的人、最近几次找人的结果）；
 * - `ChatFn`：模型客户端。
 *
 * 找人的卡片内容（理由、依据、提醒、开场话）由服务端按流水线结果生成，Agent 只能引用 id，改不了内容。
 */
import { randomUUID } from "node:crypto";
import type { EventContext } from "@jiaoji/schema";
import { spokenTime } from "@jiaoji/server";
import type {
  ProfileData,
  CompareTable,
  NeedView,
  PersonBrief,
  PersonCoverage,
  PersonDetail,
  ShortlistView,
} from "@jiaoji/schema";
import { InMemoryExposure } from "./exposure";
import { find } from "./pipeline";
import type { ExposureLedger } from "./pipeline";
import type { MatchModels } from "./pipeline";
import { answerFromCards, createMatchModels, createPresenter } from "./models";
import type { ChatFn } from "./models";
import { coverage, present, summaryLine } from "./present";
import type { Presentation } from "./present";
import { RecallIndex, hybridRecall } from "./recall";
import { redactForModel } from "./safety";
import type { Archetype, CardFact, MatchCard } from "./types";
import { extractJson } from "./json";

/** 简卡里展示的公开信息；不含联系方式 */
export interface PersonProfile {
  id: string;
  name: string;
  handle?: string;
  tagline?: string;
  tags?: string[];
  page?: ProfileData;
}

export interface MatchData {
  /** 本场成员的匹配卡，不含读者本人。事实已按读者的权限裁剪，且允许引用 */
  members(eventId: string, viewerId: string): Promise<MatchCard[]>;
  /** 某人的匹配卡；读者看不到这个人时返回 null */
  card(eventId: string, viewerId: string, userId: string): Promise<MatchCard | null>;
  /** 读者自己的匹配卡；没有已发布的画像时返回 null */
  ownCard(eventId: string, viewerId: string): Promise<MatchCard | null>;
  profile(
    eventId: string,
    viewerId: string,
    userId: string,
    view?: "none" | "about" | "full",
  ): Promise<PersonProfile | null>;
  /** 限定范围找人时，范围里有哪些人；活动没开签到或组队时返回 null */
  pool(eventId: string, scope: "checked_in" | "no_team"): Promise<string[] | null>;
}

export interface RunRecord {
  id: string;
  query: string;
  /** 角度 id → 角度名 */
  angles: Record<string, string>;
  /** 这次理解出的目标和各角度的判断标准（“我理解的需求”用）；旧记录没有 */
  goal?: string;
  angleDefs?: NeedView["angles"];
  people: {
    id: string;
    angle: string;
    fit: "direct" | "partial" | "weak";
    coverage: PersonCoverage[];
  }[];
}

export interface SessionState {
  /** 用户自己说的自我介绍拆出来的事实（没有已发布画像时用） */
  asker?: MatchCard;
  known: string[];
  skipped: string[];
  interested: string[];
  /** 本次对话里出现过的人（简卡里展示过的），按出现顺序 */
  seen: string[];
  /** 用户的反馈提示，下次找人时带上 */
  hints: string[];
  runs: RunRecord[];
  drafts: { id: string; person: string; note: string }[];
  /** 最近一次推荐里每个人简卡上的理由等，回顾或再次展示时沿用 */
  briefs: Record<string, Partial<PersonBrief>>;
}

export const emptySession = (): SessionState => ({
  known: [],
  skipped: [],
  interested: [],
  seen: [],
  hints: [],
  runs: [],
  drafts: [],
  briefs: {},
});

export interface MatchSessions {
  get(conversationId: string): Promise<SessionState>;
  set(conversationId: string, state: SessionState): Promise<void>;
}

export class MemorySessions implements MatchSessions {
  private readonly map = new Map<string, SessionState>();
  async get(id: string) {
    return structuredClone(this.map.get(id) ?? emptySession());
  }
  async set(id: string, state: SessionState) {
    this.map.set(id, structuredClone(state));
  }
}

export interface Owner {
  userId: string;
  conversationId: string;
}

export interface MatchServiceOptions {
  data: MatchData;
  chat: ChatFn;
  sessions: MatchSessions;
  /** 这个读者此刻在哪场活动里 */
  resolveEvent: (owner: { userId: string; conversationId?: string }) => Promise<string | undefined>;
  /** 活动主题和推荐目标传给找人 AI 使用。 */
  eventContext?: (eventId: string) => Promise<EventContext | null>;
  now?: () => number;
  random?: () => number;
  /** 召回候选上限，默认 50 */
  recallLimit?: number;
  /** 曝光账本；多实例部署要传共用的（exposure-redis.ts） */
  exposure?: (at: number) => ExposureLedger;
}

export type FindScope = "all" | "checked_in" | "no_team";

export class MatchError extends Error {}

/** 会话状态按“用户 + 对话”存，别人猜到对话 ID 也读不到 */
const sessionKey = (o: { userId: string; conversationId?: string }) =>
  `${o.userId}:${o.conversationId ?? ""}`;

const clip = (text: string, n: number) => {
  const flat = text.replace(/\s+/gu, " ").trim();
  return flat.length > n ? `${flat.slice(0, n - 1)}…` : flat;
};

const HOUR = 60 * 60 * 1000;

export function createMatchService(options: MatchServiceOptions) {
  const { data, chat, sessions } = options;
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  const models = createMatchModels(chat);
  const presenter = createPresenter(chat);

  /** 没给账本时计在进程内，按天一份（只适合单实例和测试） */
  const ledgers = new Map<string, InMemoryExposure>();
  function ledgerFor(at: number): ExposureLedger {
    if (options.exposure) return options.exposure(at);
    const day = new Date(at).toISOString().slice(0, 10);
    let ledger = ledgers.get(day);
    if (!ledger) {
      ledgers.clear();
      ledger = new InMemoryExposure(at - (at % HOUR), Date.parse(`${day}T00:00:00Z`));
      ledgers.set(day, ledger);
    }
    ledger.startWindow(at - (at % HOUR));
    return ledger;
  }

  /** 召回索引：每场活动缓存一分钟，成员资料变化后最多一分钟生效 */
  const indexes = new Map<
    string,
    { at: number; viewer: string; cards: MatchCard[]; index: RecallIndex }
  >();
  async function indexFor(eventId: string, viewerId: string) {
    const hit = indexes.get(`${eventId}:${viewerId}`);
    if (hit && now() - hit.at < 60_000) return hit;
    const cards = await data.members(eventId, viewerId);
    const entry = { at: now(), viewer: viewerId, cards, index: new RecallIndex(cards) };
    indexes.set(`${eventId}:${viewerId}`, entry);
    return entry;
  }

  /** 只在某个范围里找。范围随时在变，不缓存 */
  async function scoped(eventId: string, viewerId: string, scope: FindScope) {
    const everyone = await indexFor(eventId, viewerId);
    if (scope === "all") return everyone;
    const ids = await data.pool(eventId, scope);
    const board = scope === "checked_in" ? "签到" : "组队";
    if (!ids) throw new MatchError(`这场活动没有开${board}，不能按这个范围找，可以改成全场`);
    const allowed = new Set(ids);
    const cards = everyone.cards.filter((card) => allowed.has(card.userId));
    if (!cards.length) throw new MatchError("这个范围里暂时没有可以推荐的人，可以改成全场");
    return { cards, index: new RecallIndex(cards) };
  }

  async function eventOf(owner: { userId: string; conversationId?: string }) {
    const eventId = await options.resolveEvent(owner);
    if (!eventId) throw new MatchError("这个对话没有关联的活动，无法找人");
    return eventId;
  }

  async function eventBrief(eventId: string) {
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

  async function briefOf(
    eventId: string,
    viewerId: string,
    userId: string,
    extra: Partial<PersonBrief> = {},
    view: "none" | "about" | "full" = "about",
  ): Promise<PersonBrief | null> {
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
  async function askerFromIntro(intro: string): Promise<MatchCard | undefined> {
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

  return {
    /** 当前活动事实与可推荐画像统计，供事实问答使用 */
    async eventInfo(owner: Owner) {
      const eventId = await eventOf(owner);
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
    },

    /** 找人：整条流水线，并生成人物简卡（由工具层推到对话里） */
    async find(owner: Owner, args: { query: string; about_me?: string; scope?: FindScope }) {
      const eventId = await eventOf(owner);
      const event = await eventBrief(eventId);
      const state = await sessions.get(sessionKey(owner));
      const at = now();
      const { cards, index } = await scoped(eventId, owner.userId, args.scope ?? "all");
      let asker = (await data.ownCard(eventId, owner.userId)) ?? state.asker;
      if (!asker && args.about_me?.trim()) {
        asker = await askerFromIntro(args.about_me).catch(() => undefined);
        if (asker) state.asker = asker;
      }
      const query = [args.query, ...state.hints.map((h) => `（用户反馈：${h}）`)].join("\n");
      state.hints = [];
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
      const runId = randomUUID();
      const result = await find({
        askerId: owner.userId,
        ...(asker ? { asker } : {}),
        query,
        models: wrapped,
        recall: hybridRecall(cards, index, { limit: options.recallLimit ?? 50 }),
        ledger: ledgerFor(at),
        now: at,
        maxCandidates: options.recallLimit ?? 50,
        random,
      });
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
          const brief = await briefOf(eventId, owner.userId, pick.userId, {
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
      const record: RunRecord = {
        id: runId,
        query: args.query,
        angles: Object.fromEntries(result.angles.map((a: Archetype) => [a.id, a.label])),
        goal: result.intent.goal,
        angleDefs: result.angles.map((a: Archetype) => ({
          id: a.id,
          label: clip(a.label, 30),
          criteria: a.criteria.map((c) => ({
            id: c.id,
            text: clip(c.text, 80),
            importance: c.importance,
          })),
        })),
        people: items.map(({ brief, pick, angle }) => ({
          id: brief.id,
          angle: angle.id,
          fit: pick.fit,
          coverage: coverage(pick, angle),
        })),
      };
      state.runs = [record, ...state.runs].slice(0, 5);
      state.seen = [...new Set([...state.seen, ...items.map((x) => x.brief.id)])].slice(-60);
      for (const { brief } of items) {
        const { angle, fit, reason, evidence, note, opener } = brief;
        state.briefs[brief.id] = {
          ...(angle ? { angle } : {}),
          ...(fit ? { fit } : {}),
          ...(reason ? { reason } : {}),
          ...(evidence ? { evidence } : {}),
          ...(note ? { note } : {}),
          ...(opener ? { opener } : {}),
        };
      }
      await sessions.set(sessionKey(owner), state);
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
    },

    /** 浏览本场成员的简卡（兜底列表） */
    async browse(
      owner: Owner,
      args: { tag?: string; text?: string; limit: number; offset: number },
    ) {
      const eventId = await eventOf(owner);
      const event = await eventBrief(eventId);
      const { cards } = await indexFor(eventId, owner.userId);
      const all = (
        await Promise.all(
          cards.map((card) => briefOf(eventId, owner.userId, card.userId, {}, "none")),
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
    },

    /** 某人的详情：TA 自己写的、对读者可见的事实；有这次找人的结果时附上逐条对照 */
    async getPerson(
      viewer: { userId: string; conversationId?: string },
      id: string,
    ): Promise<PersonDetail> {
      const eventId = await eventOf(viewer);
      const card = await data.card(eventId, viewer.userId, id);
      const state = viewer.conversationId ? await sessions.get(sessionKey(viewer)) : undefined;
      const brief = card
        ? await briefOf(eventId, viewer.userId, id, runBrief(state, id), "full")
        : null;
      if (!card || !brief) throw new MatchError("找不到这个人，或你没有权限查看");
      const rec = state?.runs.flatMap((r) => r.people.filter((p) => p.id === id))[0];
      const { page, ...summary } = brief;
      return {
        brief: summary,
        ...(page ? { page } : {}),
        facts: card.facts.slice(0, 60).map((f) => ({
          id: f.id.slice(0, 40),
          role: f.role,
          block: f.block.slice(0, 40),
          text: clip(redactForModel(f.text), 600),
        })),
        ...(rec && rec.coverage.length > 0
          ? {
              coverage: rec.coverage.map((c) => ({
                text: clip(c.text, 80),
                importance: c.importance,
                level: c.level,
                ...(c.quote ? { quote: clip(c.quote, 200) } : {}),
              })),
            }
          : {}),
      };
    },

    /** 一批简卡：展示给用户；理由取这次对话里最近一次推荐 */
    async cards(owner: Owner, ids: string[]): Promise<PersonBrief[]> {
      const eventId = await eventOf(owner);
      const state = await sessions.get(sessionKey(owner));
      const briefs = await Promise.all(
        [...new Set(ids)].map((id) => briefOf(eventId, owner.userId, id, runBrief(state, id))),
      );
      const ok = briefs.filter((b): b is PersonBrief => b !== null);
      if (ok.length === 0) throw new MatchError("找不到这些人，或你没有权限查看");
      state.seen = [...new Set([...state.seen, ...ok.map((b) => b.id)])].slice(-60);
      await sessions.set(sessionKey(owner), state);
      return ok;
    },

    /** 并排对比表：行是判断标准（取各人在最近一次找人里的逐条对照的并集），没评过的格子为 null */
    async compareTable(owner: Owner, ids: string[], focus?: string): Promise<CompareTable> {
      const state = await sessions.get(sessionKey(owner));
      const people = await this.cards(owner, ids);
      if (people.length < 2) throw new MatchError("至少需要两位本场成员才能对比");
      const rows = new Map<string, CompareTable["rows"][number]>();
      for (const [column, person] of people.entries()) {
        const rec = state.runs.flatMap((r) => r.people.filter((p) => p.id === person.id))[0];
        for (const c of rec?.coverage ?? []) {
          const row = rows.get(c.text) ?? {
            text: clip(c.text, 80),
            importance: c.importance,
            cells: people.map(() => null),
          };
          row.cells[column] = { level: c.level, ...(c.quote ? { quote: clip(c.quote, 200) } : {}) };
          rows.set(c.text, row);
        }
      }
      return {
        ...(focus ? { focus: clip(focus, 100) } : {}),
        people: people.slice(0, 4),
        rows: [...rows.values()].slice(0, 8),
      };
    },

    /** “我理解的需求”：最近一次（或指定的）找人用的目标和判断标准 */
    async need(owner: Owner, runId?: string): Promise<NeedView> {
      const state = await sessions.get(sessionKey(owner));
      const run = runId ? state.runs.find((r) => r.id === runId) : state.runs[0];
      if (!run?.angleDefs) throw new MatchError("还没有找过人，先用 match.find 找一次");
      return {
        run_id: run.id,
        query: clip(run.query, 300),
        goal: clip(run.goal ?? run.query, 200),
        angles: run.angleDefs,
      };
    },

    /** 候选夹：标记过“想认识”的人和起草过的介绍 */
    async shortlist(owner: Owner): Promise<ShortlistView> {
      const eventId = await eventOf(owner);
      const state = await sessions.get(sessionKey(owner));
      const people = (
        await Promise.all(
          state.interested.map((id) => briefOf(eventId, owner.userId, id, runBrief(state, id))),
        )
      ).filter((b): b is PersonBrief => b !== null);
      return {
        people: people.slice(0, 20),
        drafts: state.drafts
          .filter((d) => people.some((p) => p.id === d.person))
          .map((d) => ({ draft_id: d.id, person_id: d.person, note: d.note })),
      };
    },

    /** 回答关于某几个人的问题：只依据 TA 们自己写的资料，并核对；核对不过重写一次，仍不过就给原文 */
    async askAbout(owner: Owner, ids: string[], question: string) {
      const eventId = await eventOf(owner);
      const state = await sessions.get(sessionKey(owner));
      const asker = (await data.ownCard(eventId, owner.userId)) ?? state.asker;
      const people = (
        await Promise.all(
          [...new Set(ids)].map(async (id) => {
            const [card, profile] = await Promise.all([
              data.card(eventId, owner.userId, id),
              data.profile(eventId, owner.userId, id, "none"),
            ]);
            return card && profile ? { label: profile.name, card } : undefined;
          }),
        )
      ).filter((p): p is NonNullable<typeof p> => p !== undefined);
      if (people.length === 0) throw new MatchError("找不到这些人，或你没有权限查看");
      const facts = people.flatMap((p) => p.card.facts);
      let feedback: string[] = [];
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const answer = await answerFromCards(chat, {
            question,
            people,
            ...(asker ? { asker } : {}),
            feedback,
          });
          if (!answer) continue;
          const draft = {
            headline: answer,
            evidence: [],
            caveat: "",
            opener: "",
            fit: "partial",
            source: "model",
          } as Presentation;
          const unsupported =
            (await presenter.check?.(
              { asker } as Parameters<NonNullable<typeof presenter.check>>[0],
              draft,
              facts,
            )) ?? [];
          if (unsupported.length === 0) return { answer, grounded: true };
          feedback = unsupported;
        } catch {
          /* 重试一次 */
        }
      }
      const lines = people.flatMap((p) => [
        `${p.label} 自己写的：`,
        ...p.card.facts.slice(0, 3).map((f) => `· ${clip(redactForModel(f.text), 160)}`),
      ]);
      return {
        answer: `这个我没法从资料里确认，下面是 TA 自己写的，你可以直接问 TA：\n${lines.join("\n")}`,
        grounded: false,
      };
    },

    async compare(owner: Owner, ids: string[], focus?: string) {
      const state = await sessions.get(sessionKey(owner));
      const need = state.runs[0]?.query;
      const by = focus ?? (need ? `用户这次想找的：${need}` : "整体情况");
      return this.askAbout(
        owner,
        ids,
        `按「${by}」把这几位做个简短对比，并建议用户先聊谁（让用户自己拿主意）。`,
      );
    },

    async feedback(owner: Owner, args: { run_id: string; kind: string; ids?: string[] }) {
      const state = await sessions.get(sessionKey(owner));
      const run = state.runs.find((r) => r.id === args.run_id);
      if (!run) throw new MatchError("找不到这次找人的记录");
      const targets = args.ids && args.ids.length > 0 ? args.ids : run.people.map((p) => p.id);
      const add = (list: string[]) => [...new Set([...list, ...targets])];
      if (args.kind === "known") state.known = add(state.known);
      else if (args.kind === "interested") state.interested = add(state.interested);
      else {
        state.skipped = add(state.skipped);
        if (args.kind === "too_shallow")
          state.hints = [...state.hints, "太浅了，想要更具体、做得更深的人"];
        if (args.kind === "wrong_direction") state.hints = [...state.hints, "方向不对，换个角度找"];
      }
      await sessions.set(sessionKey(owner), state);
      return { ok: true };
    },

    /** 起草介绍：只是草稿，发送由用户在界面上点击（任务 24） */
    async introduce(owner: Owner, args: { id: string; note: string }) {
      const eventId = await eventOf(owner);
      const brief = await briefOf(eventId, owner.userId, args.id);
      if (!brief) throw new MatchError("找不到这个人，或你没有权限查看");
      const state = await sessions.get(sessionKey(owner));
      const draft = { id: randomUUID(), person: args.id, note: redactForModel(args.note) };
      state.drafts = [...state.drafts, draft].slice(-10);
      state.interested = [...new Set([...state.interested, args.id])];
      await sessions.set(sessionKey(owner), state);
      const withRun = await briefOf(eventId, owner.userId, args.id, runBrief(state, args.id));
      return { draft, brief: withRun ?? brief };
    },
  };
}

/** 这次对话里最近一次推荐过的人，简卡上沿用当时的理由（没有就空） */
function runBrief(state: SessionState | undefined, id: string): Partial<PersonBrief> {
  return state?.briefs[id] ?? {};
}

export type MatchService = ReturnType<typeof createMatchService>;
export type FindOutput = Awaited<ReturnType<MatchService["find"]>>;
