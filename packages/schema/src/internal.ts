/**
 * 服务之间的内部接口（13 第 5 节）。调用方和提供方共用这一份定义；同一进程时直接
 * 调本地实现，拆开后经 HTTP。只在内网暴露，前端和网关都到不了。
 */
import { z } from "zod";
import { ContactAudience, Uuid } from "./common";
import { ContactInput, ContactKind } from "./me";

const method = <I extends z.ZodType, O extends z.ZodType>(input: I, output: O) => ({
  input,
  output,
});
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
};

export const EVENT_INTERNAL = {
  /** 两个人都已入场的一场活动 */
  sharedEvent: method(z.object({ a: Uuid, b: Uuid }), z.object({ event_id: Uuid.nullable() })),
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

export type InternalContract = Record<string, { input: z.ZodType; output: z.ZodType }>;

/** 一组内部接口的实现或客户端 */
export type InternalApi<C extends InternalContract> = {
  [K in keyof C]: (input: z.output<C[K]["input"]>) => Promise<z.output<C[K]["output"]>>;
};
