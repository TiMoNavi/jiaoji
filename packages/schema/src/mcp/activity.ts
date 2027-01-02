import { ACTIVITY_BLOCKS } from "../extensions";
/**
 * activity.* 工具：活动现场的信息，由活动服务提供，给助手查询（17 第 4 节）。
 *
 * 全部只读。看到的内容和提问的人自己打开“现场”页看到的一样，并且去掉只有主办方才有的部分：
 * 口令、签到名单、入队申请、评委打分、没公布的名次。板块没开时返回空列表和一句说明。
 *
 * 原有工具保留字段。新增板块按自己的说明生成受限读取工具，权限以服务端为准。
 */
import { z } from "zod";
import { Uuid } from "../common";
import { defineTool, type ToolDefinition } from "./define";

/** 写好的北京时间，例如“12月25日（周五）下午3:48”，直接转述 */
const Time = z.string();
const note = z.string().optional();
const person = z.object({ id: Uuid, name: z.string() });
const text = z.string().trim().max(60).optional().describe("关键词，只留包含它的；不填就是全部");

export const ActivityScheduleArgs = z.object({
  when: z
    .enum(["all", "now", "next", "favorites"])
    .default("all")
    .describe("now 正在进行，next 接下来的几个，favorites 用户自己收藏的"),
  text,
});
export const ActivityScheduleOutput = z.object({
  now: Time,
  items: z.array(
    z.object({
      title: z.string(),
      starts_at: Time,
      ends_at: Time.nullable(),
      status: z.enum(["past", "now", "upcoming"]),
      track: z.string(),
      location: z.string(),
      speaker: z.string(),
      description: z.string(),
      favorite: z.boolean(),
    }),
  ),
  note,
});

export const ActivityTeamsArgs = z.object({
  text,
  joinable_only: z.boolean().default(false).describe("只看还能申请加入的队伍"),
});
export const ActivityTeamsOutput = z.object({
  teams: z.array(
    z.object({
      id: Uuid,
      name: z.string(),
      recruiting: z.string(),
      members: z.array(person),
      max_size: z.int(),
      closes_at: Time.nullable(),
      joinable: z.boolean(),
      mine: z.boolean(),
      applied: z.boolean(),
    }),
  ),
  note,
});

export const ActivityProjectsArgs = z.object({ text });
export const ActivityProjectsOutput = z.object({
  projects: z.array(
    z.object({
      id: Uuid,
      title: z.string(),
      summary: z.string(),
      by: z.string(),
      members: z.array(person),
      mine: z.boolean(),
    }),
  ),
  note,
});

const Placing = z.object({
  title: z.string(),
  by: z.string(),
  track: z.string(),
  rank: z.int().nullable(),
  votes: z.int(),
});
export const ActivityContestOutput = z.object({
  contests: z.array(
    z.object({
      name: z.string(),
      open: z.boolean(),
      closes_at: Time.nullable(),
      tracks: z.array(z.string()),
      criteria: z.array(z.string()),
      votes_per_person: z.int(),
      /** 仅核实人数后才提供，暂不可查与空名单分开。 */
      entry_count: z.int().nonnegative().optional(),
      /** 主办方公布之后才有 */
      results: z.array(Placing).nullable(),
    }),
  ),
  note,
});

export const ActivityGamesOutput = z.object({
  tasks: z.array(
    z.object({
      title: z.string(),
      description: z.string(),
      how: z.string(),
      closes_at: Time.nullable(),
      done: z.boolean(),
    }),
  ),
  lotteries: z.array(
    z.object({
      name: z.string(),
      eligible: z.boolean(),
      prizes: z.array(z.object({ name: z.string(), count: z.int(), winners: z.array(z.string()) })),
    }),
  ),
  note,
});

export const ActivityMineOutput = z.object({
  checkins: z.array(z.object({ name: z.string(), at: Time.nullable() })),
  favorites: z.array(z.string()),
  /** 本人所在的队伍，连同招募要求：替用户找队友时可以直接当作需求 */
  teams: z.array(
    z.object({ name: z.string(), recruiting: z.string(), size: z.int(), max_size: z.int() }),
  ),
  applied_teams: z.array(z.string()),
  projects: z.array(z.object({ title: z.string(), summary: z.string() })),
  tasks: z.array(z.object({ name: z.string(), done: z.int(), total: z.int() })),
});

export const ActivityPersonArgs = z.object({ id: Uuid });
export const ActivityPersonOutput = z.object({
  teams: z.array(
    z.object({
      name: z.string(),
      recruiting: z.string(),
      leader: z.boolean(),
      size: z.int(),
      max_size: z.int(),
    }),
  ),
  projects: z.array(
    z.object({
      title: z.string(),
      summary: z.string(),
      /** 几个人一起做的；大于 1 就不能说成个人成果 */
      made_by: z.int(),
      team_name: z.string().nullable(),
    }),
  ),
  results: z.array(Placing.pick({ title: true, track: true, rank: true })),
  prizes: z.array(z.string()),
  note,
});

export const ActivityOrganizerOutput = z.object({
  organizer_name: z.string(),
  announcement: z.string(),
  notes: z.array(z.string()),
  highlights: z.array(z.object({ title: z.string(), text: z.string() })),
  fee: z.string(),
  capacity: z.int().nullable(),
  /** 主办方的人；参加者名单不对成员公开时为空 */
  people: z.array(person),
  note,
});

const read = <I extends z.ZodType, O extends z.ZodType>(
  name: string,
  description: string,
  input: I,
  output: O,
): ToolDefinition<I, O> =>
  defineTool({
    name: `activity.${name}`,
    namespace: "activity",
    status: "stable",
    sideEffect: "none",
    description,
    input,
    output,
  });

export const activitySchedule = read(
  "schedule",
  "查本场日程：现在在进行什么、接下来是什么、某个环节在哪里、谁来讲、用户收藏了哪些。",
  ActivityScheduleArgs,
  ActivityScheduleOutput,
);
export const activityTeams = read(
  "teams",
  "查本场的队伍：名字、招募要求、成员、队伍还收不收人（joinable）。申请加入由用户在界面上点，你不能代为申请。",
  ActivityTeamsArgs,
  ActivityTeamsOutput,
);
export const activityProjects = read(
  "projects",
  "查项目看板上已经提交的项目：名称、简介、谁做的。",
  ActivityProjectsArgs,
  ActivityProjectsOutput,
);
export const activityContest = read(
  "contest",
  "查比赛安排：赛道、评分项、截止时间，以及已经公布的名次。results 为 null 表示暂时看不到公开名次，照实说，不要猜。",
  z.object({}),
  ActivityContestOutput,
);
export const activityGames = read(
  "games",
  "查现场的打卡任务和抽奖：有哪些任务、怎么完成、用户做了哪些、有什么奖、谁中了奖。",
  z.object({}),
  ActivityGamesOutput,
);
export const activityMine = read(
  "mine",
  "查用户自己在本场的进度：签到、收藏的环节、所在队伍和招募要求、交了什么项目、完成了几项任务。替用户找队友或搭档之前先看它。",
  z.object({}),
  ActivityMineOutput,
);
export const activityPerson = read(
  "person",
  "查某个人在本场活动里公开的轨迹：在哪支队伍、做了什么项目、公布的名次、中的奖。id 来自推荐卡片、队伍或项目成员；只知道名字时，先用 activity.teams、activity.projects 或 match.browse 找到这个人。查到的只是本场的情况，TA 的经历用 match.ask_about。",
  ActivityPersonArgs,
  ActivityPersonOutput,
);
export const activityOrganizer = read(
  "organizer",
  "查主办方信息：主办方名称、负责的人、公告、须知、亮点、费用和名额。",
  z.object({}),
  ActivityOrganizerOutput,
);

export const ActivitySummaryOutput = z.strictObject({
  items: z
    .array(z.strictObject({ title: z.string().max(30), detail: z.string().max(500) }))
    .max(40),
});
export const extensionReadTools = ACTIVITY_BLOCKS.filter((def) => def.engine !== "native").flatMap(
  (def) =>
    def.ai.map((feature) =>
      read(def.kind, feature.description, z.strictObject({}), ActivitySummaryOutput),
    ),
);

export const ACTIVITY_TOOLS = [
  activitySchedule,
  activityTeams,
  activityProjects,
  activityContest,
  activityGames,
  activityMine,
  activityPerson,
  activityOrganizer,
  ...extensionReadTools,
] as const;
