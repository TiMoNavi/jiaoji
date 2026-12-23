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

export const InternalAccount = z.object({
  id: Uuid,
  displayName: z.string(),
  handle: z.string().nullable(),
  ageBand: z.string(),
  status: z.string(),
  createdAt: z.coerce.date(),
  providers: z.array(z.string()),
  avatarUpdatedAt: z.coerce.date().nullable(),
});

export const IDENTITY_INTERNAL = {
  /** 按请求带来的 Cookie 认人 */
  authenticate: method(z.object({ cookie: z.string() }), z.object({ user_id: Uuid.nullable() })),
  cards: method(z.object({ ids: z.array(Uuid) }), z.object({ cards: z.array(InternalUserCard) })),
  isDeleting: method(z.object({ user_id: Uuid }), z.object({ deleting: z.boolean() })),
  byHandle: method(
    z.object({ handle: z.string() }),
    z.object({ card: InternalUserCard.nullable() }),
  ),
  /** “允许用于推荐”默认开启：从没记录过才记一条同意，重复调用无副作用 */
  defaultMatchConsent: method(z.object({ user_id: Uuid, at: z.coerce.date() }), z.object({})),
  /** 这批人里没关闭“允许用于推荐”的 */
  matchConsented: method(z.object({ ids: z.array(Uuid) }), z.object({ ids: z.array(Uuid) })),
  /** 本人的账号资料（个人主页用） */
  account: method(z.object({ user_id: Uuid }), z.object({ account: InternalAccount.nullable() })),
  rename: method(z.object({ user_id: Uuid, display_name: z.string() }), z.object({})),
  avatar: method(
    z.object({ user_id: Uuid }),
    z.object({
      avatar: z
        .object({ content_type: z.string(), base64: z.string(), updated_at: z.coerce.date() })
        .nullable(),
    }),
  ),
  saveAvatar: method(
    z.object({
      user_id: Uuid,
      content_type: z.string(),
      base64: z.string(),
      updated_at: z.coerce.date(),
    }),
    z.object({}),
  ),
  removeAvatar: method(z.object({ user_id: Uuid }), z.object({})),
};

export const EVENT_INTERNAL = {
  /** 两个人都已入场的一场活动 */
  sharedEvent: method(z.object({ a: Uuid, b: Uuid }), z.object({ event_id: Uuid.nullable() })),
  /** 本场已入场的成员 */
  activeMembers: method(z.object({ event_id: Uuid }), z.object({ ids: z.array(Uuid) })),
  /** 找人默认用哪一场 */
  matchEvent: method(z.object({ user_id: Uuid }), z.object({ event_id: Uuid.nullable() })),
  context: method(z.object({ event_id: Uuid }), z.object({ context: EventContext.nullable() })),
  /** 画像访谈默认跟哪一场（还没结束的） */
  currentEvent: method(z.object({ user_id: Uuid }), z.object({ event_id: Uuid.nullable() })),
  /** 注册时带的邀请码：identity 请 event 把人加进活动 */
  join: method(z.object({ user_id: Uuid, code: z.string() }), z.object({ state: z.string() })),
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

const Onboarding = z.object({
  name: z.string(),
  role: z.string(),
  skills: z.array(z.string()),
  interests: z.array(z.string()),
  material: z.string(),
});
const StoredOnboarding = z.object({ profile: z.unknown(), updated_at: z.string().nullable() });

/** 事实带着各自的可见范围和 AI 用途，读者能看什么由调用方经 policy 裁剪 */
export const PROFILE_INTERNAL = {
  publishedFacts: method(
    z.object({ ids: z.array(Uuid) }),
    z.object({ people: z.array(z.object({ user_id: Uuid, facts: z.array(PublishedFact) })) }),
    15_000,
  ),
  publishedPage: method(z.object({ user_id: Uuid }), z.object({ page: ProfileData.nullable() })),
  /** 这批人里发布过画像的 */
  publishedUserIds: method(z.object({ ids: z.array(Uuid) }), z.object({ ids: z.array(Uuid) })),
  publishedAt: method(z.object({ user_id: Uuid }), z.object({ at: z.coerce.date().nullable() })),
  /** 本人撤下发布；只给持有本人会话的一方调用 */
  unpublish: method(z.object({ user_id: Uuid }), z.object({})),
  onboarding: method(z.object({ user_id: Uuid }), StoredOnboarding),
  saveOnboarding: method(z.object({ user_id: Uuid, data: Onboarding }), StoredOnboarding),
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

const ConversationModuleName = z.enum(["profile", "event", "people"]);
const Maybe = z.object({ event_id: Uuid.nullable() });

/** 对话和消息归 agent；别的服务要用时走这里 */
export const AGENT_INTERNAL = {
  /** 本人的、指定模块的对话 */
  find: method(
    z.object({ user_id: Uuid, id: Uuid, module: ConversationModuleName }),
    z.object({ conversation: z.object({ id: Uuid, event_id: Uuid.nullable() }).nullable() }),
  ),
  create: method(
    z.object({ user_id: Uuid, module: ConversationModuleName, event_id: Uuid }),
    z.object({ id: Uuid }),
  ),
  eventId: method(z.object({ id: Uuid }), Maybe),
  /** 只绑还没绑定的对话；返回最终生效的活动 */
  bindEvent: method(z.object({ id: Uuid, event_id: Uuid }), z.object({ event_id: Uuid })),
  unbindEvent: method(z.object({ event_id: Uuid }), Done),
  /** 本人在这场对话里说过的话（已遮蔽联系方式），新的在前 */
  userTexts: method(
    z.object({ id: Uuid, limit: z.number().int().positive().optional() }),
    z.object({ texts: z.array(z.string()) }),
  ),
  latestUserAt: method(z.object({ id: Uuid }), z.object({ at: z.coerce.date().nullable() })),
};

const ToolOwner = z.object({ userId: Uuid, conversationId: z.string(), turn: z.number().int() });

/** 提供 AI 工具的服务都实现这一组；只有 agent 调用 */
export const TOOL_INTERNAL = {
  list: method(
    z.object({}),
    z.object({
      tools: z.array(
        z.object({
          namespace: z.string(),
          auditName: z.string().optional(),
          definition: z.looseObject({
            name: z.string(),
            description: z.string().optional(),
            inputSchema: z.looseObject({ type: z.literal("object") }),
          }),
        }),
      ),
    }),
  ),
  /** 要推给前端的指令随结果带回，由持有对话的一方推送 */
  call: method(
    z.object({ owner: ToolOwner, namespace: z.string(), name: z.string(), input: z.unknown() }),
    z.object({ output: z.unknown(), directives: z.array(z.unknown()) }),
    120_000,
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
