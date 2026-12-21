/**
 * 第三批积木：教育经历、奖项与证书、语言、论文、演讲与采访、开源仓库、书影音、地点。
 * 来自 prototypes/profile-module-selection.md 的模块目录（那里的硬规则：只写本人确认、可核实的内容，
 * 不把参赛或课程经历写成奖项，不由所在地推断语言水平，不依据照片背景补地点）。
 *
 * 约定同 p1.ts：联系方式不得出现在任何积木的 item 或 props 中。
 */
import { z } from "zod";
import { HttpUrl } from "../common";
import { defineBlock, role } from "./define";

const shortText = (max = 80) => z.string().min(1).max(max);
const longText = (max = 300) => z.string().min(1).max(max);
const YearMonth = z.string().regex(/^\d{4}(-\d{2})?$/, "YYYY 或 YYYY-MM");

export const educationBlock = defineBlock({
  type: "education",
  label: "教育经历",
  group: "ability",
  priority: "P2",
  role: "evidence",
  cardinality: "many",
  summary: "专业、学位和时间。学校可省略，同一段经历只记一次。",
  item: z
    .object({
      school: role(shortText(80), "evidence").optional(),
      major: role(shortText(60), "evidence").optional(),
      degree: shortText(30).optional(),
      period: shortText(40).optional(),
      start: YearMonth.optional(),
      end: YearMonth.optional(),
      details: z.array(longText(160)).max(4).default([]),
    })
    .refine(
      (x) => x.school || x.major || x.degree || x.details.length,
      "请写明专业、学位或学习内容",
    ),
  props: z.object({}),
  variants: ["timeline"],
});

export const awardsBlock = defineBlock({
  type: "awards",
  label: "奖项与证书",
  group: "ability",
  priority: "P2",
  role: "evidence",
  cardinality: "many",
  summary: "可核实的获奖和资格证书。参赛、听课不算奖项或证书；颁发方不明就不写。",
  item: z.object({
    title: role(shortText(80), "evidence"),
    kind: z.enum(["award", "certificate"]).default("award"),
    issuer: shortText(60).optional(),
    date: shortText(20).optional(),
    note: longText(160).optional(),
  }),
  props: z.object({}),
  variants: ["list"],
});

export const languagesBlock = defineBlock({
  type: "languages",
  label: "语言",
  group: "identity",
  priority: "P2",
  role: "identity",
  cardinality: "many",
  summary: "会的语言和水平，水平用本人的说法（母语、流利、工作可用……）。不由所在地或姓名推断。",
  item: z.object({
    language: role(shortText(30), "identity"),
    level: shortText(30).optional(),
    note: shortText(80).optional(),
  }),
  props: z.object({}),
  variants: ["list"],
});

export const publicationsBlock = defineBlock({
  type: "publications",
  label: "论文",
  group: "ability",
  priority: "P2",
  role: "evidence",
  cardinality: "many",
  summary: "可核实的论文：题目、刊物或会议、年份、本人是第几作者。链接只放本人提交的公开地址。",
  item: z.object({
    title: role(shortText(160), "evidence"),
    venue: shortText(80).optional(),
    year: z
      .string()
      .regex(/^\d{4}$/, "YYYY")
      .optional(),
    authorship: shortText(40).optional(),
    href: HttpUrl.optional(),
  }),
  props: z.object({}),
  variants: ["list"],
});

export const talksBlock = defineBlock({
  type: "talks",
  label: "演讲与采访",
  group: "ability",
  priority: "P2",
  role: "evidence",
  cardinality: "many",
  summary: "可核实的演讲、播客、采访记录。同一场活动只写一次。",
  item: z.object({
    title: role(shortText(120), "evidence"),
    kind: z.enum(["talk", "podcast", "interview"]).default("talk"),
    event: shortText(80).optional(),
    date: shortText(20).optional(),
    href: HttpUrl.optional(),
  }),
  props: z.object({}),
  variants: ["list"],
});

export const reposBlock = defineBlock({
  type: "repos",
  label: "开源仓库",
  group: "ability",
  priority: "P2",
  role: "evidence",
  cardinality: "many",
  summary: "公开的代码仓库和本人在里面做了什么。团队仓库要写清本人的贡献，不写成个人作品。",
  item: z.object({
    name: role(shortText(80), "evidence"),
    description: longText(200).optional(),
    language: shortText(30).optional(),
    contribution: role(longText(200), "evidence", { description: "本人的贡献" }).optional(),
    href: HttpUrl,
  }),
  props: z.object({}),
  variants: ["list"],
});

export const bookshelfBlock = defineBlock({
  type: "bookshelf",
  label: "书影音",
  group: "personal",
  priority: "P2",
  role: "interest",
  cardinality: "many",
  summary: "书、电影、音乐等具体条目，加一句为什么。只写本人确认的，不凭兴趣猜。",
  item: z.object({
    title: role(shortText(80), "interest"),
    kind: z.enum(["book", "film", "music", "other"]).default("other"),
    by: shortText(60).optional(),
    note: role(longText(160), "interest").optional(),
  }),
  props: z.object({}),
  variants: ["list"],
});

export const placesBlock = defineBlock({
  type: "places",
  label: "地点",
  group: "personal",
  priority: "P2",
  role: "interest",
  cardinality: "many",
  summary: "居住、到访或常去的地点，加一句话。不依据照片背景、IP 或工作地点补地点。",
  item: z.object({
    name: role(shortText(60), "interest"),
    note: longText(160).optional(),
  }),
  props: z.object({}),
  variants: ["list"],
});

/**
 * 这次来（D22）：取代页面上的“本场想找”。写本人自己——为什么来、关心什么、想弄明白或体验什么；
 * 此刻想找谁交给找人模块。按活动区分，每场一条。
 */
export const purposeBlock = defineBlock({
  type: "purpose",
  label: "这次来",
  group: "collab",
  priority: "P1",
  role: "now",
  cardinality: "one",
  eventScoped: true,
  summary:
    "这一场活动本人为什么来、关心什么、想弄明白或体验什么，一两句本人口吻的话；可以带最多 3 个愿意聊的话题。写自己，不写“想找什么样的人”。",
  item: z.object({
    statement: role(shortText(120), "now", { scope: "event" }),
    topics: z
      .array(role(shortText(40), "interest", { scope: "event" }))
      .max(3)
      .default([]),
  }),
  props: z.object({}),
  variants: ["statement"],
});

export const P3_BLOCKS = [
  educationBlock,
  awardsBlock,
  languagesBlock,
  publicationsBlock,
  talksBlock,
  reposBlock,
  bookshelfBlock,
  placesBlock,
  purposeBlock,
] as const;
