/**
 * match.* 工具：推荐模块对 Agent 的接口（09 第 4 节，任务 41）。
 *
 * 分工：排序和挑人由服务端流水线完成，Agent 只负责对话。因此：
 * - `match.find` 在服务端运行整条流水线，并**由服务端**把结果以卡片的形式推到对话里（`ui.show_people`），
 *   Agent 不能改卡片上的内容；返回给 Agent 的是同一批人的摘要，用来接着聊；
 * - 追问和比较（`match.ask_about`、`match.compare`）的回答同样由服务端写好并核对过，Agent 转述，不自己编；
 * - 发布、交换联系方式、发出介绍请求只能由人在界面上点击，这里没有对应的 AI 工具：
 *   `match.introduce` 只生成草稿，用户在详情里点“发送介绍请求”才发出（任务 24）。
 *
 * 联系方式不会出现在任何输入或输出里。
 */
import { z } from "zod";
import { Uuid } from "../common";
import { EventTemplateId } from "../phase-guide";
import { FactRole } from "../fact";
import { MatchPersonCard } from "../match-card";
import { ProfileData } from "../profile-data";
import { defineTool } from "./define";

/** 对口程度：direct 必须项都有明确依据；partial 都至少沾边且至少一半有明确依据；weak 其余（只在没有更合适的人时作为“最接近”出现） */
export const MatchFit = z.enum(["direct", "partial", "weak"]).meta({ id: "MatchFit" });
export type MatchFit = z.infer<typeof MatchFit>;

/**
 * 简卡：对话里一张小卡片的内容。只带对读者可见的公开信息，不带联系方式。
 * 推荐给出的简卡带 angle / reason / evidence / note / opener；浏览列表里的简卡没有这几项。
 */
export const PersonBrief = z
  .object({
    recommendation_id: Uuid.optional(),
    id: Uuid,
    name: z.string().min(1).max(40),
    handle: z.string().max(40).optional(),
    /** 一句话介绍，没有就空 */
    tagline: z.string().max(120).default(""),
    tags: z.array(z.string().max(20)).max(5).default([]),
    /** 角度名：直接对口 / 补你缺的 / 志同道合……由这次的需求决定 */
    angle: z.string().max(30).optional(),
    fit: MatchFit.optional(),
    /** 一句话：为什么值得聊 */
    reason: z.string().max(300).optional(),
    /** 一条 TA 自己写的原文，逐字摘录 */
    evidence: z.string().max(200).optional(),
    /** 一句话提醒：先说长处，再说一处聊了才知道的地方 */
    note: z.string().max(120).optional(),
    /** 开场话 */
    opener: z.string().max(120).optional(),
    /** 仅供 UI 简卡渲染的已发布封面和关于我，按同场权限裁剪。 */
    page: ProfileData.optional(),
  })
  .meta({ id: "PersonBrief" });
export type PersonBrief = z.infer<typeof PersonBrief>;

/** 详情里的一条事实：TA 自己写的，且对读者可见 */
export const PersonFact = z.object({
  id: z.string().max(40),
  role: FactRole,
  /** 所属栏目，用于分组展示 */
  block: z.string().max(40),
  text: z.string().max(600),
});

/** 逐条对照：这次需求的每条判断标准，TA 的资料支撑到什么程度，附原文 */
export const PersonCoverage = z.object({
  text: z.string().max(80),
  importance: z.enum(["must", "important", "nice"]),
  /** 0 没写到 · 1 沾边或自述 · 2 写了内容 · 3 具体、可核对 */
  level: z.int().min(0).max(3),
  quote: z.string().max(200).optional(),
});

export type PersonCoverage = z.infer<typeof PersonCoverage>;
export type PersonFact = z.infer<typeof PersonFact>;

export const PersonDetail = z
  .object({
    brief: PersonBrief,
    /** 同场读者看到的卡片，包含此刻仍允许本场成员查看的需要。 */
    card: MatchPersonCard.optional(),
    /** 发布的画像页面，供详情抽屉与介绍请求复用。 */
    page: ProfileData.optional(),
    facts: z.array(PersonFact).max(60),
    /** 来自这次找人的结果；浏览或没有找过时没有 */
    coverage: z.array(PersonCoverage).max(6).optional(),
  })
  .meta({ id: "PersonDetail" });
export type PersonDetail = z.infer<typeof PersonDetail>;

/** 对比表：行是这次找人的判断标准，列是被比较的人；没评过的格子是 null */
export const CompareTable = z
  .object({
    focus: z.string().max(100).optional(),
    people: z.array(PersonBrief).min(2).max(4),
    rows: z
      .array(
        z.object({
          text: z.string().max(80),
          importance: z.enum(["must", "important", "nice"]),
          cells: z.array(
            z
              .object({
                level: z.int().min(0).max(3),
                quote: z.string().max(200).optional(),
              })
              .nullable(),
          ),
        }),
      )
      .max(8),
  })
  .meta({ id: "CompareTable" });
export type CompareTable = z.infer<typeof CompareTable>;

/** “我理解的需求”：这次找人用的目标、角度和判断标准，用户可以改了再找 */
export const NeedView = z
  .object({
    run_id: Uuid,
    query: z.string().max(300),
    goal: z.string().max(200),
    angles: z
      .array(
        z.object({
          id: z.string().max(20),
          label: z.string().max(30),
          criteria: z
            .array(
              z.object({
                id: z.string().max(20),
                text: z.string().max(80),
                importance: z.enum(["must", "important", "nice"]),
              }),
            )
            .max(6),
        }),
      )
      .max(4),
  })
  .meta({ id: "NeedView" });
export type NeedView = z.infer<typeof NeedView>;

export const ShortlistView = z
  .object({
    people: z.array(PersonBrief).max(20),
    /** 起草过但还没发出的介绍；发送由人在界面上点击（任务 24） */
    drafts: z
      .array(z.object({ draft_id: Uuid, person_id: Uuid, note: z.string().max(300) }))
      .max(10),
  })
  .meta({ id: "ShortlistView" });
export type ShortlistView = z.infer<typeof ShortlistView>;

// 仅界面可以读取发布页，模型工具结果的契约也排除它。
const AgentBrief = PersonBrief.omit({ page: true, handle: true });
const AgentDetail = PersonDetail.omit({ page: true, card: true }).extend({ brief: AgentBrief });

export const MatchFindArgs = z.object({
  /** 用户此刻想找什么样的人，用用户自己的话；联系方式会被服务端遮蔽 */
  query: z.string().min(1).max(300),
  /** 兼容旧请求。不能替代本人已发布的资料，也不用于推荐。 */
  about_me: z.string().max(300).optional(),
  /** 从哪些人里找。只在用户明确要求时才限定 */
  scope: z
    .enum(["all", "checked_in", "no_team"])
    .default("all")
    .describe("all 全场；checked_in 只找已签到、人在现场的；no_team 只找还没有队伍的"),
});
const phase = {
  template_id: EventTemplateId.optional(),
  current_phase: z.string().optional(),
  phase_label: z.string().optional(),
  phase_goal: z.string().optional(),
  phase_gap: z.boolean().optional(),
  phase_version: z.int().nonnegative().optional(),
};
const event = z
  .object({
    title: z.string(),
    description: z.string(),
    starts_at: z.string().optional(),
    ends_at: z.string().optional(),
    audience: z.string(),
    match_goals: z.array(z.string()),
    ...phase,
  })
  .nullish();

export const MatchFindOutput = z.object({
  event,
  empty_reason: z.string().optional(),
  matchable_profile_count: z.int().nonnegative().optional(),
  status: z.enum(["ok", "empty", "clarify"]),
  /** status = clarify 时，需要问用户的一个具体问题 */
  question: z.string().optional(),
  run_id: Uuid,
  /** 有没有人完全满足主要要求；false 时给的是“比较接近”的人，要如实说 */
  solved: z.boolean(),
  /** 开头那句话，已经由服务端写好，直接说即可；表示可匹配画像，不是报名人数 */
  summary: z.string(),
  people: z.array(AgentBrief).max(4),
});

export const MatchEventInfoOutput = z.object({
  ...phase,
  title: z.string().max(80),
  description: z.string().max(2000),
  /** 写好的北京时间，直接转述 */
  starts_at: z.string().optional(),
  ends_at: z.string().optional(),
  location: z.string().max(80).optional(),
  /** 已入场成员数，不含待审批申请 */
  registered_count: z.int().nonnegative(),
  /** 已发布且允许向当前用户推荐的画像数 */
  discoverable_count: z.int().nonnegative(),
});

export const MatchBrowseArgs = z.object({
  tag: z.string().max(20).optional(),
  text: z.string().max(60).optional(),
  limit: z.int().min(1).max(12).default(8),
  offset: z.int().min(0).default(0),
});
export const MatchBrowseOutput = z.object({
  event,
  meaning: z.string().optional(),
  total: z.int().nonnegative(),
  people: z.array(AgentBrief).max(12),
});

export const MatchGetPersonArgs = z.object({ id: Uuid });
export const MatchAskAboutArgs = z.object({
  ids: z.array(Uuid).min(1).max(4),
  question: z.string().min(1).max(200),
});
export const MatchCompareArgs = z.object({
  ids: z.array(Uuid).min(2).max(4),
  /** 用户最关心的角度，没有就按这次的需求比 */
  focus: z.string().max(100).optional(),
});
export const MatchAnswer = z.object({
  /** 服务端写好并核对过的回答，直接转述 */
  answer: z.string(),
  /** 回答是否通过了对资料的核对；false 时回答是 TA 自己写的原文 */
  grounded: z.boolean(),
});

export const MATCH_FEEDBACK_KINDS = [
  "swap",
  "too_shallow",
  "wrong_direction",
  "known",
  "interested",
] as const;
export const MatchFeedbackArgs = z.object({
  run_id: Uuid,
  kind: z.enum(MATCH_FEEDBACK_KINDS),
  /** 针对哪几位；没有就针对这一批 */
  ids: z.array(Uuid).max(4).optional(),
});
export const MatchIntroduceArgs = z.object({ id: Uuid, note: z.string().min(1).max(300) });

export const matchFind = defineTool({
  name: "match.find",
  namespace: "match",
  status: "stable",
  sideEffect: "ui",
  description:
    "按用户此刻的需要找人。服务端完成理解、召回、评估、校验和限流，并把最多 4 张人物简卡直接推到对话里，你不要重复卡片上的内容，只用一两句话引入，再用 ui.ask_choice 问下一步。需要追问时返回 status=clarify 和一个问题，用一句话问用户。不要自己排序、不要自己挑人。结果只覆盖有可见画像且同意匹配的成员，不等于活动报名人数；没有候选时不要说无人报名。",
  input: MatchFindArgs,
  output: MatchFindOutput,
});
export const matchEventInfo = defineTool({
  name: "match.event_info",
  namespace: "match",
  status: "stable",
  sideEffect: "none",
  description:
    "读取当前活动的事实信息，包括活动时间、地点、报名人数和可推荐画像数。用户询问活动事实或报名统计时必须先调用此工具，报名人数与可推荐画像数是不同指标。",
  input: z.object({}),
  output: MatchEventInfoOutput,
});
export const matchBrowse = defineTool({
  name: "match.browse",
  namespace: "match",
  status: "stable",
  sideEffect: "none",
  description:
    "按标签或关键词浏览本场可用于匹配的成员简卡（兜底列表）。total 是有可见画像且同意匹配的人数，不是报名总人数。total 为 0 时只能说暂时没有可匹配的画像，不能说无人报名。返回简卡摘要；要展示给用户，把选中的 id 交给 ui.show_people。",
  input: MatchBrowseArgs,
  output: MatchBrowseOutput,
});
export const matchGetPerson = defineTool({
  name: "match.get_person",
  namespace: "match",
  status: "stable",
  sideEffect: "none",
  description:
    "读取某个人对你可见、可以引用的全部资料（TA 自己写的事实）。只用来了解情况；回答用户关于某人的问题请用 match.ask_about。",
  input: MatchGetPersonArgs,
  output: AgentDetail,
});
export const matchAskAbout = defineTool({
  name: "match.ask_about",
  namespace: "match",
  status: "stable",
  sideEffect: "none",
  description:
    "回答用户关于某几个人的问题（做过什么、擅长什么、谁更适合）。服务端只依据 TA 们自己写的资料作答并核对过，你直接转述，不要自己补充。可以指本次对话里出现过的任何人。",
  input: MatchAskAboutArgs,
  output: MatchAnswer,
});
export const matchCompare = defineTool({
  name: "match.compare",
  namespace: "match",
  status: "stable",
  sideEffect: "none",
  description: "把几个人按用户关心的角度并排比较，并给出先聊谁的建议。回答同样已核对，直接转述。",
  input: MatchCompareArgs,
  output: MatchAnswer,
});
export const matchFeedback = defineTool({
  name: "match.feedback",
  namespace: "match",
  status: "stable",
  sideEffect: "draft",
  description:
    "记录用户的反馈：swap 换一批、too_shallow 太浅了、wrong_direction 方向不对、known 已经认识、interested 想认识。记录后再调用 match.find 重新找。",
  input: MatchFeedbackArgs,
  output: z.object({ ok: z.boolean() }),
});
export const matchIntroduce = defineTool({
  name: "match.introduce",
  namespace: "match",
  status: "stable",
  sideEffect: "ui",
  description:
    "为用户想认识的人起草一段开场介绍并打开 TA 的详情。只是草稿：发送由用户在界面上点“发送介绍请求”，对方本人确认后才会交换联系方式。你不能发送，也不要说已经发送。",
  input: MatchIntroduceArgs,
  output: z.object({ draft_id: Uuid, note: z.string(), status: z.literal("draft") }),
});

export const MATCH_TOOLS = [
  matchEventInfo,
  matchFind,
  matchBrowse,
  matchGetPerson,
  matchAskAbout,
  matchCompare,
  matchFeedback,
  matchIntroduce,
] as const;
