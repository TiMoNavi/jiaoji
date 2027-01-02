/** 主办方的名单（18 第 2 节）。名单和核验信息没有 AI 工具，推荐和助手都读不到。 */
import { z } from "zod";
import { InitialSetup } from "./initial-setup";
import { IsoDateTime, Uuid } from "./common";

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
  "class_name",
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
  initial_setup: InitialSetup.optional(),
  /** 不填时沿用已设用途。旧名单和首次导入默认直通。 */
  admits: z.boolean().optional(),
  mapping: RosterMapping,
  methods: z.array(RosterMethod).min(1),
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
  roster_receipt: Uuid.optional(),
  added: z.number().int(),
  updated: z.number().int(),
  skipped: z.number().int(),
  issues: z.array(RosterIssue),
});

export const RosterStatus = z.enum(["unclaimed", "awaiting", "claimed"]);
/** 本场的当面核对号，只用于区分同名申请人，不能作为入场凭证。 */
const RosterReference = z.string().regex(/^[0-9A-F]{4}(-[0-9A-F]{4}){2}$/);
export const RosterApplication = z.object({
  /** 批准或拒绝时使用申请编号，不能使用名单行号。 */
  id: Uuid,
  claimant: z.string(),
  submitted_at: IsoDateTime,
  reference: RosterReference,
  /** 已核对身份，保留待本人补题的原申请，主办方仍可撤销。 */
  verified_pending_form: z.boolean().optional(),
});
export type RosterApplication = z.infer<typeof RosterApplication>;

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
  applications: z.array(RosterApplication).default([]),
});
export type RosterEntry = z.infer<typeof RosterEntry>;
export const RosterSettings = z.object({ admits: z.boolean() });
export type RosterSettings = z.infer<typeof RosterSettings>;

export const RosterOverview = z.object({
  /** 创建者只读核对首次导入，名单有变动后不再返回。 */
  roster_receipt: Uuid.optional(),
  admits: z.boolean(),
  methods: z.array(RosterMethod),
  total: z.number().int(),
  claimed: z.number().int(),
  /** 待核对的申请份数，同一行可有多份。已核对但尚未补答的不再计入。 */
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
  admits: z.boolean(),
  event_id: Uuid,
  title: z.string(),
  methods: z.array(RosterMethod),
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
  /** 本人是否已实际入场，与名单用途分开。 */
  admitted: z.boolean(),
  state: z.enum(["claimed", "awaiting", "not_found"]),
  event_id: Uuid,
  prefill: RosterPrefill.nullable(),
  /** 仅学号时提供本人核对号，无论是否匹配都相同。 */
  reference: RosterReference.optional(),
});
export type RosterClaimResult = z.infer<typeof RosterClaimResult>;
