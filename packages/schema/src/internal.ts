/**
 * 服务之间的内部接口（13 第 5 节）。调用方和提供方共用这一份定义；同一进程时直接
 * 调本地实现，拆开后经 HTTP。只在内网暴露，前端和网关都到不了。
 */
import { z } from "zod";
import { AiUse, Audience, ContactAudience, Uuid } from "./common";
import { FactRole, FactStatus } from "./fact";
import { EventContext } from "./lens";
import { ProfileData } from "./profile-data";
import { ContactInput, ContactKind } from "./me";

const method = <I extends z.ZodType, O extends z.ZodType>(
  input: I,
  output: O,
  /** 默认 5 秒；抓网页、读图这类慢操作单独放宽 */
  timeoutMs?: number,
) => ({ input, output, timeoutMs });
const Done = z.object({});

export const InternalUserCard = z.object({
  id: Uuid,
  displayName: z.string(),
  handle: z.string().nullable(),
  ageBand: z.string(),
  status: z.string(),
  avatarUpdatedAt: z.coerce.date().nullable(),
});

export const IDENTITY_INTERNAL = {
  /** 按请求带来的 Cookie 认人 */
  authenticate: method(z.object({ cookie: z.string() }), z.object({ user_id: Uuid.nullable() })),
  cards: method(z.object({ ids: z.array(Uuid) }), z.object({ cards: z.array(InternalUserCard) })),
  isDeleting: method(z.object({ user_id: Uuid }), z.object({ deleting: z.boolean() })),
  /** 这批人里没关闭“允许用于推荐”的 */
  matchConsented: method(z.object({ ids: z.array(Uuid) }), z.object({ ids: z.array(Uuid) })),
};

export const EVENT_INTERNAL = {
  /** 两个人都已入场的一场活动 */
  sharedEvent: method(z.object({ a: Uuid, b: Uuid }), z.object({ event_id: Uuid.nullable() })),
  /** 本场已入场的成员 */
  activeMembers: method(z.object({ event_id: Uuid }), z.object({ ids: z.array(Uuid) })),
  /** 找人默认用哪一场 */
  matchEvent: method(z.object({ user_id: Uuid }), z.object({ event_id: Uuid.nullable() })),
  context: method(z.object({ event_id: Uuid }), z.object({ context: EventContext.nullable() })),
};

const PublishedFact = z.object({
  id: z.string(),
  role: FactRole,
  block: z.string(),
  text: z.string(),
  data: z.unknown(),
  policy: z.object({
    audience: Audience,
    aiUse: z.array(AiUse),
    eventId: z.string().nullable(),
    status: FactStatus,
  }),
});

/** 只给推荐用。事实带着各自的可见范围和 AI 用途，读者能看什么由调用方经 policy 裁剪 */
export const PROFILE_INTERNAL = {
  publishedFacts: method(
    z.object({ ids: z.array(Uuid) }),
    z.object({ people: z.array(z.object({ user_id: Uuid, facts: z.array(PublishedFact) })) }),
    15_000,
  ),
  publishedPage: method(z.object({ user_id: Uuid }), z.object({ page: ProfileData.nullable() })),
};

export const MATCH_INTERNAL = {
  /** AI 的 match.* 和找人用的 ui.* 工具。要推给前端的指令随结果带回，由持有对话的一方推送 */
  tool: method(
    z.object({
      owner: z.object({ userId: Uuid, conversationId: z.string(), turn: z.number().int() }),
      name: z.string(),
      input: z.unknown(),
    }),
    z.object({ output: z.unknown(), directives: z.array(z.unknown()) }),
    120_000,
  ),
};

const Visible = z.object({ kind: ContactKind, label: z.string(), value: z.string() });
const Stored = Visible.extend({ id: Uuid, audience: ContactAudience });
const QrKind = z.enum(["wechat", "social"]);

export const CONTACT_INTERNAL = {
  connected: method(z.object({ a: Uuid, b: Uuid }), z.object({ connected: z.boolean() })),
  list: method(z.object({ user_id: Uuid }), z.object({ items: z.array(Stored) })),
  add: method(z.object({ user_id: Uuid, input: ContactInput }), z.object({ id: Uuid })),
  update: method(
    z.object({ user_id: Uuid, id: Uuid, input: ContactInput }),
    z.object({ found: z.boolean() }),
  ),
  remove: method(z.object({ user_id: Uuid, id: Uuid }), Done),
  /** 访问者按受众看得到的联系方式；看别人的会留访问记录 */
  visibleTo: method(
    z.object({ viewer_id: Uuid.nullable(), owner_id: Uuid, same_event: z.boolean() }),
    z.object({ items: z.array(Visible) }),
  ),
  qrStatus: method(
    z.object({ user_id: Uuid }),
    z.object({ wechat: z.boolean(), social: z.boolean() }),
  ),
  saveQr: method(z.object({ user_id: Uuid, kind: QrKind, base64: z.string() }), Done),
  removeQr: method(z.object({ user_id: Uuid, kind: QrKind }), Done),
};

const MaterialDigest = z.object({
  id: Uuid,
  kind: z.string(),
  title: z.string().optional(),
  url: z.string().optional(),
  status: z.string(),
  chunks: z.number().int(),
  excerpt: z.string().optional(),
});

export const MaterialToolName = z.enum([
  "material.list",
  "material.read",
  "material.fetch_link",
  "material.describe_photo",
]);

export const MATERIAL_INTERNAL = {
  /** 本人已解析好的资料正文；核对引文用 */
  texts: method(
    z.object({ user_id: Uuid, ids: z.array(Uuid) }),
    z.object({ items: z.array(z.object({ id: Uuid, text: z.string() })) }),
  ),
  /** 本人交过的资料：状态和开头一段 */
  digest: method(z.object({ user_id: Uuid }), z.object({ items: z.array(MaterialDigest) })),
  /** AI 的 material.* 工具；参数和返回按工具契约在提供方校验 */
  tool: method(
    z.object({ user_id: Uuid, name: MaterialToolName, input: z.unknown() }),
    z.object({ output: z.unknown() }),
    90_000,
  ),
  /** 可用作头像的照片（不超过 256KB） */
  avatarImage: method(
    z.object({ user_id: Uuid, id: Uuid }),
    z.object({
      base64: z.string(),
      content_type: z.literal("image/webp"),
      filename: z.string().optional(),
      description: z.string().optional(),
      face_count: z.number().int(),
    }),
    30_000,
  ),
};

export type InternalContract = Record<
  string,
  { input: z.ZodType; output: z.ZodType; timeoutMs?: number }
>;

/** 一组内部接口的实现或客户端 */
export type InternalApi<C extends InternalContract> = {
  [K in keyof C]: (input: z.output<C[K]["input"]>) => Promise<z.output<C[K]["output"]>>;
};
