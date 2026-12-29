import { z } from "zod";
import { ACTIVITY_LIMIT } from "../activity";
import { Uuid, IsoDateTime } from "../common";
import { query } from "./common";

const source = {
  activity_id: Uuid,
  target_id: Uuid,
  source_version: z.string().min(1).max(96),
};

export const ActivityCardReference = z.strictObject({
  ...source,
  kind: z.enum(["team", "project", "session", "task"]),
});
export type ActivityCardReference = z.infer<typeof ActivityCardReference>;

const label = z.string().min(1);
const team = z.strictObject({
  ...source,
  kind: z.literal("team"),
  title: label,
  recruiting: z.string(),
  gaps: z.array(label).max(8),
  remaining: z.int().positive(),
  actions: z.array(z.enum(["view", "apply", "withdraw"])),
});
export type ActivityTeamCard = z.infer<typeof team>;

const project = z.strictObject({
  ...source,
  kind: z.literal("project"),
  title: label,
  summary: z.string(),
  gaps: z.array(label).max(8),
  team_name: z.string().nullable(),
  /** 仅供匹配服务复验发布、推荐和介绍权限，不能据此直接推荐作者。 */
  author_id: Uuid.nullable(),
  placements: z.array(
    z.strictObject({ contest_id: Uuid, track: z.string(), rank: z.int().positive().nullable() }),
  ),
  actions: z.array(z.literal("view")),
});
export type ActivityProjectCard = z.infer<typeof project>;

const session = z.strictObject({
  activity_id: Uuid,
  target_id: Uuid,
  title: label,
  track: z.string(),
  location: z.string(),
  speaker: z.string(),
  starts_at: IsoDateTime,
  ends_at: IsoDateTime.nullable(),
  favorite: z.boolean(),
});
export type ActivityHomeSession = z.infer<typeof session>;

const sessionCard = session.extend({
  ...source,
  kind: z.literal("session"),
  when: z.enum(["current", "upcoming"]),
  actions: z.array(z.enum(["view", "favorite", "unfavorite"])),
});
export type ActivitySessionCard = z.infer<typeof sessionCard>;

const task = z.strictObject({
  ...source,
  kind: z.literal("task"),
  title: label,
  description: z.string(),
  verify: z.enum(["self", "code", "organizer"]),
  actions: z.array(z.enum(["complete", "enter_code", "ask_staff"])),
});
export type ActivityTaskCard = z.infer<typeof task>;

export const ActivityCard = z.discriminatedUnion("kind", [team, project, sessionCard, task]);
export type ActivityCard = z.infer<typeof ActivityCard>;

import { homeFields } from "../generated/extensions/home";
export type { ActivityHomeAction } from "./module-status";
/** 关闭的板块只保留入口名、编号和关闭状态，进度字段缺省。 */
export const ActivityHomeModule = z.discriminatedUnion("kind", homeFields);
export type ActivityHomeModule = z.infer<typeof ActivityHomeModule>;

const stamp = { event_id: Uuid, as_of: IsoDateTime };
export const ActivityHome = z.strictObject({
  ...stamp,
  ended: z.boolean(),
  modules: z.array(ActivityHomeModule).max(ACTIVITY_LIMIT),
  schedule: z.strictObject({
    current: session.nullable(),
    next: session.nullable(),
    previous: session.nullable(),
    upcoming: z.array(session).max(2),
  }),
});
export type ActivityHome = z.infer<typeof ActivityHome>;

export const ActivityCards = z.strictObject({ ...stamp, items: z.array(ActivityCard) });
export type ActivityCards = z.infer<typeof ActivityCards>;
export const ActivityTeamContext = z.strictObject({ ...stamp, team });
export type ActivityTeamContext = z.infer<typeof ActivityTeamContext>;

const member = z.strictObject({ event_id: Uuid, user_id: Uuid });
const request = member.extend({ track: z.string().trim().max(30).optional() });
const admission = z.strictObject({ user_id: Uuid, admission_id: Uuid });
export const ACTIVITY_PUBLICATION = {
  publicationTargets: query(member, z.strictObject({ targets: z.array(admission) })),
};
const published = z.array(admission).optional();
const cards = request.extend({
  published,
  references: z.array(ActivityCardReference).max(100).optional(),
});
const context = member.extend({
  published,
  activity_id: Uuid,
  team_id: Uuid,
  source_version: source.source_version.optional(),
});
export type ActivityHomeRequest = z.infer<typeof request>;
export type ActivityCardsRequest = z.infer<typeof cards>;
export type ActivityTeamRequest = z.infer<typeof context>;

export const ACTIVITY_CARD_QUERIES = {
  /** 普通首页只验入场资格，不读取画像。 */
  home: query(request, ActivityHome, 15_000),
  /** 仅给已发布的本人。引用旧卡时按最新来源与操作重新核对，失效卡不返回。 */
  cards: query(cards, ActivityCards, 15_000),
  /** 发布版、本人仍在队、有招募缺口且未满员才允许用本队缺口找人。 */
  teamContext: query(context, ActivityTeamContext, 15_000),
};
