/**
 * 活动里的功能模块（日程、签到……）的数据结构。见 docs/design/16-activity-plan.md 第 8 节。
 * 每个模块独立使用；模块之间只通过声明“提供什么、需要什么”连接。
 */
import { z } from "zod";
import { IsoDateTime, Uuid } from "./common";

export const ACTIVITY_KINDS = ["schedule", "checkin", "team", "board", "contest"] as const;
export const ActivityKind = z.enum(ACTIVITY_KINDS);
export type ActivityKind = z.infer<typeof ActivityKind>;

/** 模块之间能传递的几样东西；加模块时按需增加 */
export const ACTIVITY_RESOURCES = ["sessions", "attendees", "teams", "entries", "results"] as const;
export type ActivityResource = (typeof ACTIVITY_RESOURCES)[number];

export const ACTIVITY_LIMIT = 20;
export const SCHEDULE_ITEM_LIMIT = 100;

export const ScheduleItem = z
  .object({
    id: Uuid,
    title: z.string().trim().min(1).max(60),
    starts_at: IsoDateTime,
    ends_at: IsoDateTime.nullable(),
    /** 会场；多会场并行时用它分开 */
    track: z.string().trim().max(30),
    location: z.string().trim().max(60),
    speaker: z.string().trim().max(60),
    description: z.string().trim().max(200),
  })
  .refine((item) => !item.ends_at || Date.parse(item.ends_at) > Date.parse(item.starts_at), {
    message: "结束时间要晚于开始时间",
    path: ["ends_at"],
  });
export type ScheduleItem = z.infer<typeof ScheduleItem>;

export const ScheduleConfig = z.object({
  items: z.array(ScheduleItem).max(SCHEDULE_ITEM_LIMIT),
});
export type ScheduleConfig = z.infer<typeof ScheduleConfig>;

export const CheckinConfig = z.object({
  /** 分场签到时指向接入的日程里的一个环节 */
  item_id: Uuid.nullable(),
});
export type CheckinConfig = z.infer<typeof CheckinConfig>;

export const TEAM_SIZE_LIMIT = 50;

export const TeamConfig = z.object({
  /** 一支队伍最多几个人 */
  max_size: z.int().min(2).max(TEAM_SIZE_LIMIT),
  /** 组队截止时间；空表示不设 */
  closes_at: IsoDateTime.nullable(),
});
export type TeamConfig = z.infer<typeof TeamConfig>;

export const BoardConfig = z.object({
  /** 提交截止时间；空表示不设 */
  closes_at: IsoDateTime.nullable(),
});
export type BoardConfig = z.infer<typeof BoardConfig>;

export const ContestCriterion = z.object({
  id: Uuid,
  name: z.string().trim().min(1).max(20),
  max: z.int().min(1).max(100),
});
export type ContestCriterion = z.infer<typeof ContestCriterion>;

export const ContestConfig = z.object({
  /** 赛道名；空表示不分赛道 */
  tracks: z.array(z.string().trim().min(1).max(20)).max(8),
  criteria: z.array(ContestCriterion).min(1).max(8),
  /** 评委的账号 */
  judges: z.array(Uuid).max(30),
  /** 每个成员能投几票；0 表示不开观众投票 */
  audience_votes: z.int().min(0).max(10),
  /** 打分和投票截止时间；空表示不设 */
  closes_at: IsoDateTime.nullable(),
});
export type ContestConfig = z.infer<typeof ContestConfig>;

export interface ContestEntry {
  id: string;
  title: string;
  by: string;
  track: string;
  /** 本人参与的项目：不能给自己打分和投票 */
  mine: boolean;
}

export interface ContestResult {
  entry_id: string;
  title: string;
  by: string;
  track: string;
  /** 同一赛道内的名次；并列同名次。没有评委打分的不排名 */
  rank: number | null;
  /** 各评委总分的平均 */
  score: number | null;
  judged_by: number;
  votes: number;
}

export interface ContestData {
  entries: ContestEntry[];
  is_judge: boolean;
  /** 本人打过的分：项目 → 评分项 → 分数 */
  my_scores: Record<string, Record<string, number>>;
  my_votes: string[];
  /** 公布时间；没公布是 null */
  published_at: string | null;
  /** 公布后所有人可见；公布前只有主办方能看到实时汇总 */
  results: ContestResult[] | null;
}

export interface Person {
  user_id: string;
  display_name: string;
}

export interface TeamView {
  id: string;
  name: string;
  recruiting: string;
  leader_id: string;
  members: Person[];
  /** 只有队长和主办方能看到 */
  applicants?: (Person & { note: string })[];
}

export interface TeamData {
  teams: TeamView[];
  /** 本人所在的队伍 */
  my_team_id: string | null;
  /** 本人申请中的队伍 */
  applied: string[];
}

export interface EntryView {
  id: string;
  title: string;
  summary: string;
  url: string;
  /** 队伍项目是队名，个人项目是本人昵称 */
  by: string;
  team_id: string | null;
  members: Person[];
  updated_at: string;
  mine: boolean;
}

export interface BoardData {
  entries: EntryView[];
  /** 接了组队板块时按队伍提交 */
  by_team: boolean;
}

const title = z.string().trim().min(1).max(30);
const links = z.record(z.string().max(20), Uuid);

export const CreateActivity = z.object({
  kind: ActivityKind,
  title: title.optional(),
  config: z.unknown().optional(),
  links: links.optional(),
});
export type CreateActivity = z.infer<typeof CreateActivity>;

export const UpdateActivity = z.object({
  /** 改之前读到的版本号；别人先改过就拒绝 */
  version: z.int().nonnegative(),
  title: title.optional(),
  config: z.unknown().optional(),
  links: links.optional(),
  open: z.boolean().optional(),
});
export type UpdateActivity = z.infer<typeof UpdateActivity>;

export const ActivityAction = z.object({
  action: z.string().min(1).max(30),
  input: z.unknown().optional(),
  /** 客户端生成；同一个请求重发不会执行两次 */
  request_id: Uuid,
});
export type ActivityAction = z.infer<typeof ActivityAction>;

export interface ScheduleData {
  /** 本人收藏的环节 */
  favorites: string[];
}

export interface CheckinData {
  /** 本人签到时间 */
  checked_in_at: string | null;
  /** 只有主办方能看到：已签到的成员和应到人数 */
  present?: { user_id: string; at: string; by: "scan" | "organizer" }[];
  expected?: number;
}

export interface CheckinCode {
  token: string;
  /** 多少秒后换一个新的 */
  refresh_in: number;
}

interface ActivityBase {
  id: string;
  title: string;
  open: boolean;
  version: number;
  links: Record<string, string>;
}

export type ActivityView = ActivityBase &
  (
    | { kind: "schedule"; config: ScheduleConfig; data: ScheduleData }
    | { kind: "checkin"; config: CheckinConfig; data: CheckinData }
    | { kind: "team"; config: TeamConfig; data: TeamData }
    | { kind: "board"; config: BoardConfig; data: BoardData }
    | { kind: "contest"; config: ContestConfig; data: ContestData }
  );

export interface ActivityList {
  role: "organizer" | "member";
  items: ActivityView[];
}
