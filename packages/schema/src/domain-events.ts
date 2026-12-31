/**
 * 领域事件（outbox）。与业务写入同一事务写进 outbox 表，由投递器发到消息总线。
 * 模块之间只通过读接口和这些事件通信，不跨模块读表。见 08 第 2.7 节、09、11 第 5 节。
 */
import { z } from "zod";
import { Uuid } from "./common";
import { FactId } from "./ids";
import { MemberState } from "./event";
import { NotificationRequest } from "./notify";

export const DOMAIN_EVENTS = {
  "notification.requested": NotificationRequest,
  "profile.fact.changed": z.object({
    user_id: Uuid,
    fact_ids: z.array(FactId).min(1),
    /** 收紧受众、撤回会立即生效，推荐索引需要尽快处理 */
    change: z.enum(["upsert", "audience_tightened", "audience_loosened", "ai_use_changed"]),
    event_id: Uuid.nullable().default(null),
  }),
  "profile.published": z.object({
    user_id: Uuid,
    scope: z.string(),
    pub_no: z.int().positive(),
  }),
  "profile.withdrawn": z.object({
    user_id: Uuid,
    fact_ids: z.array(FactId).min(1),
  }),
  "consent.changed": z.object({
    user_id: Uuid,
    purpose: z.enum(["terms", "privacy", "match"]),
    granted: z.boolean(),
    policy_version: z.string(),
  }),
  "contact.granted": z.object({
    grant_id: Uuid,
    requester_id: Uuid,
    target_id: Uuid,
    event_id: Uuid.nullable().default(null),
    via: z.enum(["request", "qr_mutual"]),
  }),
  "contact.revoked": z.object({ grant_id: Uuid, by: Uuid }),
  "activity.instance.changed": z.strictObject({ event_id: Uuid, activity_id: Uuid }),
  "event.settings.changed": z.strictObject({ event_id: Uuid }),
  /** 管理者重新读取待处理数，不传人物、举报理由或对象。 */
  "event.reports.changed": z.strictObject({ event_id: Uuid }),
  /** 主办方重新读取名单申请，不投递学号、申请人或核对结果。 */
  "event.roster.changed": z.strictObject({ event_id: Uuid }),
  "event.duties.changed": z.strictObject({ event_id: Uuid }),
  /** 仅提醒推荐服务重读本场有效到场数，不投递签到人或签到记录。 */
  "activity.checkin.changed": z.strictObject({ event_id: Uuid }),
  "event.member.changed": z.object({
    event_id: Uuid,
    user_id: Uuid,
    state: MemberState,
  }),
  /** 草稿活动被删掉了，存着它的数据的服务跟着清 */
  "event.deleted": z.object({ event_id: Uuid }),
  "event.phase.changed": z.object({
    silent: z.boolean().optional(),
    event_id: Uuid,
    phase_id: z.string(),
    phase_version: z.int().positive().optional(),
  }),
  "material.status.changed": z.object({
    material_id: Uuid,
    user_id: Uuid,
    status: z.enum(["uploaded", "scanning", "parsing", "ready", "failed", "withdrawn"]),
  }),
  "account.deletion_requested": z.object({ user_id: Uuid, requested_at: z.string() }),
} as const;

export type DomainEventTopic = keyof typeof DOMAIN_EVENTS;
export type DomainEventPayload<T extends DomainEventTopic> = z.infer<(typeof DOMAIN_EVENTS)[T]>;

export const DOMAIN_EVENT_TOPICS = Object.keys(DOMAIN_EVENTS) as DomainEventTopic[];

/** 构造一条 outbox 消息并校验 payload */
export function outboxMessage<T extends DomainEventTopic>(
  topic: T,
  key: string,
  payload: z.input<(typeof DOMAIN_EVENTS)[T]>,
): { topic: T; key: string; payload: DomainEventPayload<T> } {
  const schema = DOMAIN_EVENTS[topic] as unknown as z.ZodType<DomainEventPayload<T>>;
  return { topic, key, payload: schema.parse(payload) };
}
