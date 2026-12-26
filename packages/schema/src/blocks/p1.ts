/**
 * P1 必做积木（★）的 schema。见 docs/design/06-blocks-and-templates.md 第 3 节、第 5.1 节。
 * 字段设计参考 references/profile-template/profile-data.js（Amber 模板的信息结构）。
 *
 * 约定：
 * - item 中带 x-role 的字段会进入匹配卡；没有标注的字段只用于展示。
 * - 联系方式（手机号、邮箱、微信号、二维码）不得出现在任何积木的 item 或 props 中，
 *   它们由联系方式服务单独存储（07）。
 */
import { z } from "zod";
import { ResourceKind } from "../resources";
import { HttpUrl, ImageRef } from "../common";
import { FactId } from "../ids";
import { RichLine, defineBlock, role } from "./define";

const shortText = (max = 80) => z.string().min(1).max(max);
const longText = (max = 500) => z.string().min(1).max(max);

/** 期间写法：自由文本（“2026 至今”），以及可排序的起止（YYYY 或 YYYY-MM） */
const YearMonth = z.string().regex(/^\d{4}(-\d{2})?$/, "YYYY 或 YYYY-MM");

/* ------------------------------------ 身份 ------------------------------------ */

export const coverBlock = defineBlock({
  type: "cover",
  label: "封面",
  group: "identity",
  priority: "P1",
  role: "identity",
  cardinality: "one",
  summary: "首屏：问候语、一句话定位、座右铭。一句话定位要让别人能复述你是做什么的，不是职位名称。",
  item: z.object({
    greeting: shortText(40).optional(),
    headline: role(longText(160), "identity", { description: "一句话定位" }),
    motto: role(shortText(120), "style").optional(),
    intro: role(longText(400), "identity", { description: "开场段落" }).optional(),
  }),
  props: z.object({
    style: z.enum(["grid", "gradient", "photo"]).default("grid"),
    image: ImageRef.optional(),
  }),
  variants: ["hero", "compact"],
});

export const aboutBlock = defineBlock({
  type: "about",
  label: "关于我",
  group: "identity",
  priority: "P1",
  role: "identity",
  cardinality: "many",
  summary: "基本信息表、现在在做、标签。每一行信息是一条事实，可以分别设置可见范围。",
  item: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("info"),
      label: shortText(20),
      value: role(shortText(120), "identity"),
    }),
    z.object({
      kind: z.literal("now"),
      title: shortText(40).optional(),
      position: role(shortText(120), "now", {
        description: "现在的角色，例如“AI 转型专家 @ Noumena”",
      }),
      paragraphs: z
        .array(role(longText(300), "now"))
        .max(6)
        .default([]),
    }),
    z.object({
      kind: z.literal("tags"),
      tags: z
        .array(role(shortText(24), "interest"))
        .min(1)
        .max(12),
    }),
    z.object({ kind: z.literal("bio"), text: role(longText(500), "identity") }),
    z.object({ kind: z.literal("motto"), motto: role(shortText(120), "style") }),
  ]),
  props: z.object({
    portrait: ImageRef.optional(),
  }),
  variants: ["table", "cards"],
});

/* --------------------------------- 能力与经历 --------------------------------- */

/** 个人在成果中的角色：防止把团队成果写成个人成果 */
const Contribution = z
  .enum(["individual", "lead", "core", "member", "contributor"])
  .describe("individual 个人完成；lead 主导；core 核心成员；member 参与；contributor 贡献部分");

/** 阶段：防止把原型写成已上线 */
const Stage = z.enum(["idea", "prototype", "beta", "launched", "archived"]);

export const experienceBlock = defineBlock({
  type: "experience",
  label: "经历",
  group: "ability",
  priority: "P1",
  role: "evidence",
  cardinality: "many",
  summary: "一段工作、学习或项目经历，写角色、做了什么、能提供的资源。数字必须带口径。",
  item: z.object({
    period: shortText(40).optional(),
    start: YearMonth.optional(),
    end: YearMonth.optional(),
    location: shortText(40).optional(),
    title: role(shortText(80), "evidence", { description: "职位或角色" }),
    contribution: Contribution.optional(),
    details: z.array(role(RichLine, "evidence")).max(8).default([]),
    resources: role(longText(300), "offer", { description: "这段经历让我能提供的资源" }).optional(),
    image: ImageRef.optional(),
  }),
  props: z.object({
    resourcesLabel: shortText(20).optional(),
  }),
  variants: ["timeline", "compact", "cards"],
});

export const projectsBlock = defineBlock({
  type: "projects",
  label: "作品与案例",
  group: "ability",
  priority: "P1",
  role: "evidence",
  cardinality: "many",
  summary: "作品、合作案例或产品：标题、一句话、链接、技术栈、个人还是团队、阶段。",
  item: z.object({
    title: role(shortText(80), "evidence"),
    note: role(shortText(120), "evidence").optional(),
    description: role(longText(500), "evidence").optional(),
    href: HttpUrl.optional(),
    image: ImageRef.optional(),
    stack: z
      .array(role(shortText(30), "offer"))
      .max(12)
      .optional(),
    contribution: Contribution.optional(),
    stage: Stage.optional(),
  }),
  props: z.object({}),
  variants: ["cards", "case", "product", "list"],
});

export const featuredBlock = defineBlock({
  type: "featured",
  label: "核心项目",
  group: "ability",
  priority: "P1",
  role: "evidence",
  cardinality: "many",
  summary: "最值得讲的一个项目：大图、数据、长描述。每个数字都要写明口径（basis）。",
  item: z.object({
    name: role(shortText(80), "evidence"),
    lead: shortText(60).optional(),
    position: role(shortText(120), "evidence", { description: "本人在项目中的角色" }).optional(),
    description: role(longText(800), "evidence"),
    href: HttpUrl.optional(),
    image: ImageRef.optional(),
    stage: Stage.optional(),
    stats: z
      .array(
        z.object({
          value: role(shortText(20), "evidence"),
          label: role(shortText(60), "evidence"),
          /** 口径：时间范围、统计范围。口径不明的数字不写 */
          basis: shortText(80).optional(),
        }),
      )
      .max(6)
      .default([]),
    resources: role(longText(300), "offer").optional(),
  }),
  props: z.object({}),
  variants: ["spotlight", "split"],
});

/* ------------------------------------ 合作 ------------------------------------ */

export const offersBlock = defineBlock({
  type: "offers",
  label: "能给",
  group: "collab",
  priority: "P1",
  role: "offer",
  cardinality: "many",
  summary: "明确列出“我能帮你什么”。每条都要挂在某段经历、作品或链接上（backedBy）。",
  item: z.object({
    title: role(shortText(80), "offer"),
    category: ResourceKind.optional(),
    description: role(longText(300), "offer").optional(),
    backedBy: z.array(FactId).max(5).default([]).describe("支撑这条“能给”的事实 ID"),
  }),
  props: z.object({}),
  variants: ["list", "chips"],
});

export const seekingBlock = defineBlock({
  type: "seeking",
  label: "本场想找",
  group: "collab",
  priority: "P1",
  role: "seek",
  cardinality: "many",
  eventScoped: true,
  summary:
    "本场想认识谁、想解决什么。要具体到可以行动，例如“找一位懂 ESP32 的队友，周六前组好队”。",
  item: z.object({
    title: role(shortText(100), "seek", { scope: "event" }),
    detail: role(longText(300), "seek", { scope: "event" }).optional(),
    /** 对应活动档案中的时段 id */
    phase: shortText(40).optional(),
    status: z.enum(["open", "found", "paused"]).default("open"),
  }),
  props: z.object({}),
  variants: ["list", "cards"],
});

export const collaborationBlock = defineBlock({
  type: "collaboration",
  label: "合作方式",
  group: "collab",
  priority: "P1",
  role: "offer",
  cardinality: "many",
  summary: "Coffee Chat、播客、演讲……每种方式附一句说明。",
  item: z.object({
    title: role(shortText(40), "offer"),
    note: shortText(60).optional(),
    description: role(longText(300), "offer").optional(),
    icon: shortText(24).optional(),
  }),
  props: z.object({}),
  variants: ["cards", "list"],
});

/* ------------------------------------ 个人 ------------------------------------ */

const ExternalLink = z.object({
  title: shortText(60),
  href: HttpUrl,
  platform: shortText(30).optional(),
});

export const interestsBlock = defineBlock({
  type: "interests",
  label: "兴趣",
  group: "personal",
  priority: "P1",
  role: "interest",
  cardinality: "many",
  summary: "兴趣要有画面感：一句具体描述，最好挂外链（歌单、视频、书影音）或一张照片。",
  item: z.object({
    title: role(shortText(40), "interest"),
    note: role(shortText(60), "interest").optional(),
    description: role(longText(300), "interest").optional(),
    icon: shortText(24).optional(),
    links: z.array(role(ExternalLink, "link")).max(5).default([]),
    photo: ImageRef.optional(),
  }),
  props: z.object({}),
  variants: ["cards", "list"],
});

export const galleryBlock = defineBlock({
  type: "gallery",
  label: "照片墙",
  group: "personal",
  priority: "P1",
  role: "interest",
  cardinality: "many",
  summary: "生活照片：说明文字、裁剪焦点。他人入镜的照片需要本人确认。",
  item: z.object({
    image: ImageRef,
    caption: role(shortText(60), "interest").optional(),
  }),
  props: z.object({}),
  variants: ["row", "grid", "masonry"],
});

/* --------------------------------- 社交与联系 --------------------------------- */

export const LinkVerification = z.enum(["submitted", "oauth_verified", "backlink_verified"]);

export const linksBlock = defineBlock({
  type: "links",
  label: "外链",
  group: "social",
  priority: "P1",
  role: "link",
  cardinality: "many",
  summary: "个人网站、公开社媒、GitHub。预览卡由链接抓取自动生成。邮箱、手机号不放这里。",
  item: z.object({
    title: role(shortText(60), "link"),
    href: role(HttpUrl, "link"),
    platform: shortText(30).optional(),
    description: shortText(160).optional(),
    verification: LinkVerification.default("submitted"),
    preview: ImageRef.optional(),
  }),
  props: z.object({}),
  variants: ["previews", "list", "icons"],
});

export const contactBlock = defineBlock({
  type: "contact",
  label: "联系入口",
  group: "social",
  priority: "P1",
  role: "none",
  cardinality: "none",
  summary:
    "按访问者权限显示联系渠道；没有权限时显示“想认识 TA”。渠道由联系方式服务提供，这里只放标题和话题。",
  item: null,
  props: z.object({
    headline: shortText(60).optional(),
    description: longText(300).optional(),
    topics: z.array(shortText(30)).max(8).default([]),
    avatar: ImageRef.optional(),
  }),
  variants: ["panel", "button"],
});

/* ------------------------------------ 通用 ------------------------------------ */

export const textBlock = defineBlock({
  type: "text",
  label: "文本",
  group: "general",
  priority: "P1",
  role: "none",
  cardinality: "many",
  summary: "一段 Markdown 子集文本（渲染前清洗，不允许 HTML）。",
  item: z.object({
    markdown: role(z.string().min(1).max(2000), "none"),
  }),
  props: z.object({}),
  variants: ["plain", "callout"],
});

export const P1_BLOCKS = [
  coverBlock,
  aboutBlock,
  experienceBlock,
  projectsBlock,
  featuredBlock,
  offersBlock,
  seekingBlock,
  collaborationBlock,
  interestsBlock,
  galleryBlock,
  linksBlock,
  contactBlock,
  textBlock,
] as const;
