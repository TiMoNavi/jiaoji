/**
 * P2 积木（○）的 schema：数据卡、可以问我、技术栈、引言。见 docs/design/06-blocks-and-templates.md 第 3 节。
 * 版式参考 shadcn ui kit 的 stats / faqs / feature-sections / testimonials 区块（只借结构，样式在 packages/blocks 里重写）。
 *
 * 约定同 p1.ts：联系方式不得出现在任何积木的 item 或 props 中。
 */
import { z } from "zod";
import { defineBlock, role } from "./define";

const shortText = (max = 80) => z.string().min(1).max(max);
const longText = (max = 500) => z.string().min(1).max(max);

export const statsBlock = defineBlock({
  type: "stats",
  label: "数据卡",
  group: "ability",
  priority: "P2",
  role: "evidence",
  cardinality: "many",
  summary:
    "一个大数字 + 一句说明。**每个数字必须写口径**（basis：时间范围、统计范围）；口径不明的数字不写。团队成果不写成个人成果。",
  item: z.object({
    value: role(shortText(20), "evidence", { description: "例如 40k+、18 场、−38%" }),
    label: role(shortText(60), "evidence"),
    basis: shortText(80).optional(),
  }),
  props: z.object({}),
  variants: ["strip", "grid"],
});

export const askMeBlock = defineBlock({
  type: "ask_me",
  label: "可以问我",
  group: "collab",
  priority: "P2",
  role: "interest",
  cardinality: "many",
  summary: "3–5 个本人愿意聊的话题，适合线下破冰。写成问题，对方一看就知道怎么开口。",
  item: z.object({
    question: role(shortText(80), "interest", { description: "一个可以直接拿来开口的问题" }),
    hint: role(longText(200), "interest").optional(),
    topic: role(shortText(12), "interest", {
      description: "话题的短名（≤12 字），例如“从想法到首版”。3–5 条都有短名时，页面可以排成词块",
    }).optional(),
  }),
  props: z.object({}),
  variants: ["list", "cards", "cloud"],
});

const StackLevel = z.enum(["learning", "working", "strong"]);

export const stackBlock = defineBlock({
  type: "stack",
  label: "技能与工具",
  group: "ability",
  priority: "P2",
  role: "offer",
  cardinality: "many",
  summary:
    "按类别分组的技能、工具或技术栈；熟练度只写本人认可的三档（在学 / 在用 / 擅长），不编造。",
  item: z.object({
    group: role(shortText(30), "offer", { description: "类别，例如“语言”“硬件”“设计工具”" }),
    items: z
      .array(
        z.object({
          name: role(shortText(30), "offer"),
          level: StackLevel.optional(),
        }),
      )
      .min(1)
      .max(14),
  }),
  props: z.object({}),
  variants: ["chips", "levels"],
});

export const quoteBlock = defineBlock({
  type: "quote",
  label: "引言",
  group: "personal",
  priority: "P2",
  role: "style",
  cardinality: "many",
  summary:
    "本人喜欢、认同的一句话（可注明出处）。他人对本人的评价不用这个积木——那需要对方亲自撰写并同意公开（testimonials）。",
  item: z.object({
    text: role(longText(300), "style"),
    by: shortText(60).optional(),
    source: shortText(80).optional(),
  }),
  props: z.object({}),
  variants: ["pull", "plain"],
});

/**
 * 词块拼图的两个积木：每条事实是一个词。排成无边框的淡紫方块，第一个词最大。
 * 一组 3–5 个词（maxFacts = 5；不足 3 个时页面退成一行标签）。词必须是本人认下的，不是 AI 凑的形容词。
 */
const word = (r: "evidence" | "style") =>
  z.object({
    word: role(shortText(12), r, { description: "一个词或短语，≤12 字" }),
    note: shortText(80).optional(),
  });

export const strengthsBlock = defineBlock({
  type: "strengths",
  label: "我擅长的事",
  group: "ability",
  priority: "P2",
  role: "evidence",
  cardinality: "many",
  maxFacts: 5,
  summary:
    "3–5 个能力词，每个词一条事实（≤12 字，最多 5 条）。只写本人认下、并且经历里有依据的能力；不是技术熟练度（那是 stack），也不是性格（那是 traits）。第一条最大，放最拿得出手的。",
  item: word("evidence"),
  props: z.object({}),
  variants: ["cloud", "chips"],
});

export const traitsBlock = defineBlock({
  type: "traits",
  label: "我的特点",
  group: "personal",
  priority: "P2",
  role: "style",
  cardinality: "many",
  maxFacts: 5,
  summary:
    "3–5 个本人认下的特点词，每个词一条事实（≤12 字，最多 5 条）。写本人自己的说法，不由 AI 从言行里推断性格；和 strengths 的词不重复。",
  item: word("style"),
  props: z.object({}),
  variants: ["cloud", "chips"],
});

export const P2_BLOCKS = [
  statsBlock,
  askMeBlock,
  stackBlock,
  quoteBlock,
  strengthsBlock,
  traitsBlock,
] as const;
