/** 主办方的名单（18 第 2 节）。名单和核验信息没有 AI 工具，推荐和助手都读不到。 */
import { z } from "zod";
import { Uuid } from "./common";

export const ROSTER_MAX_ROWS = 2000;
export const ROSTER_MAX_BYTES = 5 * 1024 * 1024;

/** 主办方选的核验方式，可以同时开几种 */
export const ROSTER_METHODS = ["phone", "email", "student_code", "student", "link"] as const;
export const RosterMethod = z.enum(ROSTER_METHODS);
export type RosterMethod = z.infer<typeof RosterMethod>;

/** 表里的列能对应到的字段；不对应的忽略 */
export const ROSTER_FIELDS = [
  "name",
  "phone",
  "email",
  "student_id",
  "duty",
  "org",
  "major",
  "title",
  "intro",
  "research",
  "offer",
] as const;
export const RosterField = z.enum(ROSTER_FIELDS);
export type RosterField = z.infer<typeof RosterField>;

export const RosterUpload = z.object({
  filename: z.string().min(1).max(200),
  /** 文件内容的 base64 */
  content: z.string().max(Math.ceil(ROSTER_MAX_BYTES / 3) * 4 + 4),
});
/** 列名 → 字段 */
export const RosterMapping = z.record(z.string(), RosterField);
export type RosterMapping = z.infer<typeof RosterMapping>;
export const RosterImport = RosterUpload.extend({
  mapping: RosterMapping,
  methods: z.array(RosterMethod).min(1),
  /** 核验通过是否直接入场；false 时名单只用来帮本人填资料。不传则保持原样，新名单默认 true */
  admits: z.boolean().optional(),
  /** 主办方确认已经告知名单上的人 */
  informed: z.literal(true),
});
export type RosterImport = z.infer<typeof RosterImport>;

export const RosterPreview = z.object({
  columns: z.array(z.string()),
  sample: z.array(z.array(z.string())),
  total: z.number().int(),
  suggested: RosterMapping,
});
export const RosterIssue = z.object({ row: z.number().int(), message: z.string() });
export type RosterIssue = z.infer<typeof RosterIssue>;
export const RosterImported = z.object({
  added: z.number().int(),
  updated: z.number().int(),
  skipped: z.number().int(),
  issues: z.array(RosterIssue),
});

export const RosterStatus = z.enum(["unclaimed", "awaiting", "claimed"]);
export const RosterEntry = z.object({
  id: Uuid,
  name: z.string(),
  student_id: z.string().nullable(),
  /** 只给后四位 */
  phone_tail: z.string().nullable(),
  duties: z.array(z.string()),
  status: RosterStatus,
  /** 认领或等待确认的账号昵称 */
  claimant: z.string().nullable(),
});
export type RosterEntry = z.infer<typeof RosterEntry>;
export const RosterSettings = z.object({ admits: z.boolean() });
export type RosterSettings = z.infer<typeof RosterSettings>;
export const RosterOverview = z.object({
  methods: z.array(RosterMethod),
  admits: z.boolean(),
  total: z.number().int(),
  claimed: z.number().int(),
  awaiting: z.number().int(),
  entries: z.array(RosterEntry),
});
export type RosterOverview = z.infer<typeof RosterOverview>;

/** 发核验码或个人链接：明文只在这一次返回 */
export const RosterCredentialKind = z.enum(["code", "link"]);
export const RosterCredentials = z.object({
  items: z.array(
    z.object({ name: z.string(), student_id: z.string().nullable(), secret: z.string() }),
  ),
});

/** 名单里带出来、本人可以改的资料 */
export const RosterPrefill = z.object({
  name: z.string().max(40),
  role: z.string().max(120),
  skills: z.array(z.string().max(40)).max(20),
  interests: z.array(z.string().max(40)).max(20),
  material: z.string().max(2000),
});
export type RosterPrefill = z.infer<typeof RosterPrefill>;

export const RosterLookup = z.object({
  event_id: Uuid,
  title: z.string(),
  methods: z.array(RosterMethod),
  /** 核验通过会不会直接入场 */
  admits: z.boolean(),
});

export const RosterClaim = z.object({
  /** 活动邀请码 */
  invite_code: z.string().trim().min(1).max(20),
  method: RosterMethod,
  student_id: z.string().trim().max(40).optional(),
  /** 主办方单独发的核验码，或个人链接里的令牌 */
  secret: z.string().trim().max(80).optional(),
});
export type RosterClaim = z.infer<typeof RosterClaim>;
export const RosterClaimResult = z.object({
  state: z.enum(["claimed", "awaiting", "not_found"]),
  event_id: Uuid,
  /** 这次核验是否已经让本人入场 */
  admitted: z.boolean(),
  prefill: RosterPrefill.nullable(),
});
export type RosterClaimResult = z.infer<typeof RosterClaimResult>;
