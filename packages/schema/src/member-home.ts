import { z } from "zod";
import { widgetIds } from "./generated/extensions/catalog";
import { EventAccessFlags, PhaseLimits } from "./extension-contracts";
import { IsoDateTime, Uuid } from "./common";
import { EventArtwork, EventInfo, EventCancellation, EventStatus } from "./event";
import { ActivityHome, ActivityHomeModule } from "./internal/activity-cards";
import { EventPhase } from "./lens";
import { NotificationSummary } from "./notify";
import { EventTemplateId, EntranceKind, PhaseGuide } from "./phase-guide";

const label = z.string().min(1);
const target = PhaseGuide.shape.button.shape.target;

const slot = z.strictObject({
  kind: EntranceKind,
  instance_id: Uuid.optional(),
  can_post: z.boolean().optional(),
  icon: z.string().max(1000).optional(),
  label,
  status: z.enum([
    "closed",
    "upcoming",
    "available",
    "completed",
    "readonly",
    "blocked",
    "unavailable",
  ]),
  detail: label,
  focus: z.boolean(),
  activity: ActivityHomeModule.nullable(),
});
export type MemberHomeSlot = z.infer<typeof slot>;

const step = z.strictObject({
  label,
  target,
  activity_id: Uuid.optional(),
  progress: z.enum(["done", "pending", "suggested", "closed", "unavailable"]),
});
const main = z.strictObject({
  headline: label,
  skippable: z.literal(true),
  remaining_seconds: z.int().nonnegative().nullable(),
  steps: z.array(step).max(PhaseLimits.maxSteps),
  button: z.strictObject({
    label,
    target: target.or(z.literal("retry")),
    activity_id: Uuid.optional(),
  }),
});
const profile = z.strictObject({
  title: z.literal("我的画像"),
  label,
  state: z.enum(["empty", "draft", "published", "unavailable"]),
  action: z.enum(["start", "resume", "page", "retry"]),
});

const via = PhaseGuide.shape.via.or(z.literal("history"));
const recommend = z.strictObject({
  title: z.literal("帮我找人"),
  goal: z.string(),
  via,
  state: z.enum(["locked", "available", "history", "unavailable"]),
  action: via.or(z.enum(["start", "resume", "retry"])),
  /** 只保留本场与入口，发布后必须重新核对权限、队伍和开关。 */
  return_to: z.strictObject({ event_id: Uuid, via }).nullable(),
});
const sessions = ActivityHome.shape.schedule.shape;
const agenda = EventInfo.shape.agenda;
const schedule = z.discriminatedUnion("mode", [
  z.strictObject({
    mode: z.literal("current"),
    current: sessions.current.unwrap(),
    next: sessions.next,
  }),
  z.strictObject({ mode: z.literal("upcoming"), upcoming: sessions.upcoming.min(1) }),
  z.strictObject({ mode: z.literal("break"), next: sessions.next }),
  z.strictObject({ mode: z.literal("recap"), previous: sessions.previous, agenda }),
  z.strictObject({ mode: z.literal("basic"), agenda: agenda.min(1) }),
  z.strictObject({ mode: z.enum(["empty", "unavailable"]), message: label }),
]);

export const MemberHomeTrack = z.string().trim().max(30);

/** GET /api/events/:id/home。普通入口不依赖画像。不可用的来源单独标出，不能当作零或未完成。 */
export const MemberHome = z.strictObject({
  status: EventStatus.optional(),
  cancellation: EventCancellation.optional(),
  event_id: Uuid,
  as_of: IsoDateTime,
  template_id: EventTemplateId.nullable(),
  time_zone: label,
  track: MemberHomeTrack.nullable(),
  ended: z.boolean(),
  phases: z
    .array(EventPhase.omit({ guide: true }))
    .min(1)
    .max(12),
  current_phase: EventPhase.shape.id.nullable(),
  phase_version: z.int().nonnegative(),
  phase_gap: z.boolean(),
  next_phase_at: IsoDateTime.nullable(),
  poster: EventInfo.pick({
    title: true,
    time_pending: true,
    untimed: true,
    starts_at: true,
    ends_at: true,
    location: true,
  }).extend({
    poster_id: Uuid.nullable(),
    artwork: EventArtwork.optional(),
  }),
  main,
  profile,
  recommend,
  /** 本场是否允许本人新提问。null 表示未能核对，历史会话单独验权。 */
  assistants: z
    .strictObject({
      people: z.boolean(),
      activity: z.boolean(),
      /** 本场未发布画像时区分找人关闭与需先发布。旧响应可缺省，实际提问仍看 people。 */
      people_enabled: z.boolean().optional(),
    })
    .nullable(),
  slots: z
    .array(slot)
    .max(64)
    .refine((items) => {
      const keys = items.map((item) => item.instance_id ?? item.activity?.activity_id ?? item.kind);
      return (
        keys.length === new Set(keys).size &&
        items.every(
          (item) =>
            !item.activity ||
            (item.kind === item.activity.kind &&
              (!item.instance_id || item.instance_id === item.activity.activity_id)),
        )
      );
    }),
  /** 旧场允许但不在首页宫格里的次级组件，不含关闭项或管理设置。 */
  secondary: z.array(z.enum(widgetIds)).max(20).optional(),
  entrances: EventAccessFlags.optional(),
  plaza: z.strictObject({ can_post: z.boolean(), album: z.boolean() }),
  announcement: z.string(),
  notifications: NotificationSummary.nullable(),
  schedule,
  issues: z.array(z.enum(["profiles", "activities", "contacts", "assistants", "notifications"])),
});
export type MemberHome = z.infer<typeof MemberHome>;

type FindAccess = {
  entrances?: MemberHome["entrances"];
  profile: Pick<MemberHome["profile"], "state">;
  recommend: Pick<MemberHome["recommend"], "state">;
};

/** 本场可以只隐藏“我的画像”。此时找人或回顾的可用状态已经过后端对已发布画像的核对。 */
export function canUsePublishedProfile({ entrances, profile, recommend }: FindAccess) {
  if (entrances?.people === false) return false;
  if (recommend.state !== "available" && recommend.state !== "history") return false;
  return (
    profile.state === "published" ||
    (entrances?.profile === false && profile.state === "unavailable")
  );
}
