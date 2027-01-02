/**
 * 活动里的功能模块（日程、签到……）的数据结构。见 docs/design/16-activity-plan.md 第 8 节。
 * 每个模块独立使用；模块之间只通过声明“提供什么、需要什么”连接。
 */
import { z } from "zod";
import { IsoDateTime, Uuid } from "./common";

export const ACTIVITY_KINDS = [
  "schedule",
  "checkin",
  "team",
  "board",
  "contest",
  "tasks",
  "lottery",
] as const;
export const ActivityKind = z.enum(ACTIVITY_KINDS);
export type ActivityKind = z.infer<typeof ActivityKind>;

/** 模块之间能传递的几样东西；加模块时按需增加 */
export const ACTIVITY_RESOURCES = [
  "sessions",
  "attendees",
  "teams",
  "entries",
  "results",
  "completions",
] as const;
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

/** 空或旧场未填时随板块开关开放。 */
const opening = IsoDateTime.nullable().optional();

function orderedWindow({
  opens_at,
  closes_at,
}: {
  opens_at?: string | null;
  closes_at: string | null;
}) {
  return !opens_at || !closes_at || Date.parse(opens_at) < Date.parse(closes_at);
}

export const CheckinConfig = z.object({
  opens_at: opening,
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

export const BoardConfig = z
  .object({
    opens_at: opening,
    /** 提交截止时间；空表示不设 */
    closes_at: IsoDateTime.nullable(),
  })
  .refine(orderedWindow, { message: "项目提交截止时间要晚于开放时间", path: ["closes_at"] });
export type BoardConfig = z.infer<typeof BoardConfig>;

export const ContestCriterion = z.object({
  id: Uuid,
  name: z.string().trim().min(1).max(20),
  max: z.int().min(1).max(100),
});
export type ContestCriterion = z.infer<typeof ContestCriterion>;

export const ContestConfig = z
  .object({
    /** 赛道名；空表示不分赛道 */
    tracks: z.array(z.string().trim().min(1).max(20)).max(8),
    criteria: z.array(ContestCriterion).min(1).max(8),
    /** 评委的账号 */
    judges: z.array(Uuid).max(30),
    /** 每个成员能投几票；0 表示不开观众投票 */
    audience_votes: z.int().min(0).max(10),
    /** 评分和投票按自己的开放时间执行，活动切换时段不会提前开放。 */
    opens_at: opening,
    /** 打分和投票截止时间；空表示不设 */
    closes_at: IsoDateTime.nullable(),
  })
  .refine(orderedWindow, {
    message: "比赛截止时间要晚于开放时间",
    path: ["closes_at"],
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

export const TaskItem = z.object({
  id: Uuid,
  title: z.string().trim().min(1).max(40),
  description: z.string().trim().max(200),
  /** self：本人点完成；code：输入现场公布的口令；organizer：由管理者或现场工作人员确认 */
  verify: z.enum(["self", "code", "organizer"]),
});
export type TaskItem = z.infer<typeof TaskItem>;

export const TasksConfig = z
  .object({
    tasks: z.array(TaskItem).max(30),
    opens_at: opening,
    closes_at: IsoDateTime.nullable(),
  })
  .refine(orderedWindow, { message: "打卡截止时间要晚于开放时间", path: ["closes_at"] });
export type TasksConfig = z.infer<typeof TasksConfig>;

export interface TasksData {
  /** 本人完成的任务 → 完成时间 */
  done: Record<string, string>;
  /** 管理者或现场工作人员可在开放期间查看口令 */
  codes?: Record<string, string>;
  /** 管理者或现场工作人员可查看做过任务的成员 */
  progress?: { user_id: string; name: string; done: string[] }[];
}

export const LotteryPrize = z.object({
  id: Uuid,
  name: z.string().trim().min(1).max(40),
  count: z.int().min(1).max(100),
});
export type LotteryPrize = z.infer<typeof LotteryPrize>;

export const LotteryConfig = z.object({
  opens_at: opening,
  prizes: z.array(LotteryPrize).max(10),
  /** 接了打卡任务时，至少完成几项才有资格 */
  min_tasks: z.int().min(1).max(30),
});
export type LotteryConfig = z.infer<typeof LotteryConfig>;

export interface LotteryData {
  winners: { prize_id: string; user_id: string; name: string }[];
  /** 本人现在是否在抽奖范围里 */
  eligible: boolean;
  /** 本人还未达标的条件或不能再参加的原因，符合条件时为空 */
  eligibility_reasons: string[];
  /** 尚有名额且无人可抽时的说明 */
  empty_reason?: string;
  /** 只有管理者能看到还能抽中的人数 */
  remaining?: number;
}

export interface Person {
  user_id: string;
  display_name: string;
}

/** 现场人员补签或确认任务时可选的本次入场者，不包含报名资料。 */
export interface OnsitePeople {
  /** 签到可选成员附本次入场的核对号，仅用来区分同名者。 */
  items: (Person & { checkin_ref?: string })[];
  self_id?: string;
}

export interface TeamApplication {
  id: string;
  status: "pending" | "accepted" | "rejected";
}

export interface TeamView {
  /** 被撤下的招募仅向队员留退出入口。不得展示或编辑原文，也不能再申请、审批。 */
  hidden?: boolean;
  id: string;
  name: string;
  recruiting: string;
  /** 仍在招募的方向，队长可在停招后继续查看已保存的内容。 */
  gaps: string[];
  remaining: number;
  recruitment_open: boolean;
  leader_id: string;
  members: Person[];
  /** 只有队长和主办方能看到 */
  applicants?: (Person & { note: string; application_id?: string })[];
  /** 仅本人可见，用于打开自己的申请结果。 */
  my_application?: TeamApplication;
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
  /** 作者写的项目缺口。旧作品按空数组展示。 */
  gaps: string[];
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

/** 主办方确认已获讲者授权。附件位置由服务产生，客户端只选环节和开关。 */
export const ScheduleHandouts = z.strictObject({ item_id: Uuid, on: z.boolean() });
export type ScheduleHandouts = z.infer<typeof ScheduleHandouts>;

export interface ScheduleData {
  /** 本人收藏的环节 */
  favorites: string[];
  /** 与本人其他收藏时间重叠的环节编号，不阻止收藏 */
  conflicts?: string[];
  /** 环节编号 → 本次授权的附件 entry_id。未开通的环节不返回位置。 */
  handouts?: Record<string, string>;
}

/** 旧补签没有记录职责，按 manual 处理，不推断操作者身份。 */
export type CheckinSource = "scan" | "owner" | "admin" | "staff" | "manual";

export interface CheckinData {
  /** 只向本人显示的本次入场核对号，不能用于校验身份或代替现场签到码。 */
  checkin_ref?: string;
  /** 本人有权看到的签到范围，不含日程资料或讲者信息。 */
  session_label?: string;
  /** 无法归入本次入场的历史记录，不计入有效签到。 */
  historical?: boolean;
  /** 本人签到时间 */
  checked_in_at: string | null;
  /** 本人的签到来源，不包含补签人资料 */
  source?: CheckinSource | null;
  /** 管理者和现场工作人员可见，by 保留扫码与补签的既有分类 */
  present?: {
    user_id: string;
    at: string;
    by: "scan" | "organizer";
    source?: CheckinSource;
    historical?: boolean;
    /** 改期后仅管理者可见，用于区分撤销原记录的对象。 */
    checkin_ref?: string;
  }[];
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
    | { kind: "tasks"; config: TasksConfig; data: TasksData }
    | { kind: "lottery"; config: LotteryConfig; data: LotteryData }
  );

export interface ActivityList {
  role: "organizer" | "member";
  /** 作为成员参加（管理员同时也参加） */
  participant: boolean;
  /** 能做现场补签和任务确认 */
  onsite: boolean;
  items: ActivityView[];
}
