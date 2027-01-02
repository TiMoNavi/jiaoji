/**
 * activity.* 工具的实现：把“现场”页的内容整理成助手能读的样子（契约见 packages/schema/src/mcp/activity.ts）。
 *
 * 数据一律取自 activity.list：它已经按提问的人裁剪过。提问的人是主办方时，列表里还有口令、签到名单、
 * 入队申请和没公布的名次，所以这里逐个字段挑，不整块转出去。
 */
import {
  ActivityPersonArgs,
  ActivityProjectsArgs,
  ActivityScheduleArgs,
  ActivityTeamsArgs,
  activityContest,
  activityGames,
  activityMine,
  activityOrganizer,
  activityPerson,
  activityProjects,
  activitySchedule,
  activityTeams,
  type ActivityKind,
  type EVENT_INTERNAL,
  type SIGNUP_INTERNAL,
  type InternalApi,
  type ActivityView,
  type ToolDefinition,
} from "@jiaoji/schema";
import {
  agentTool,
  AppError,
  spokenTime,
  redactMaterial,
  type AgentTool,
  type Delegation,
} from "@jiaoji/server";
import type { createActivityService } from "./service";
import { contestTiming } from "./contest";
import { availableToAssistant } from "./opening";

type Of<Kind extends ActivityKind> = Extract<ActivityView, { kind: Kind }>;
type Person = { user_id: string; display_name: string };

const LIST_LIMIT = 40;
const NEXT_LIMIT = 5;
const HOW = {
  self: "完成后自己点“完成”",
  code: "输入现场公布的口令",
  organizer: "找主办方确认",
} as const;

const people = (list: Person[]) => list.map((p) => ({ id: p.user_id, name: p.display_name }));
const matches = (wanted: string | undefined, ...fields: string[]) =>
  !wanted || fields.join(" ").toLowerCase().includes(wanted.toLowerCase());
const passed = (at: string | null, now: Date) => Boolean(at && Date.parse(at) <= now.getTime());

/** 工具结果会进模型：不管哪个字段带了联系方式都先遮掉，时间写成能直接说的中文 */
function forModel<T>(value: T): T {
  if (typeof value === "string") return redactMaterial(value) as T;
  if (Array.isArray(value)) return value.map(forModel) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => {
        // 编号里的数字会被误当成号码
        if (key === "id") return [key, item];
        const time = key === "now" || key === "at" || key.endsWith("_at");
        return [key, time && typeof item === "string" ? spokenTime(item) : forModel(item)];
      }),
    ) as T;
  }
  return value;
}

type Board = {
  userId: string;
  eventId: string;
  of: <Kind extends ActivityKind>(kind: Kind) => Of<Kind>[];
};

/** 截断太长的列表，并说明为什么是空的 */
function limited<T>(items: T[], opened: boolean, title: string) {
  if (!opened) return { items: [], note: `这场活动没有开${title}` };
  if (!items.length) return { items, note: "没有符合的内容" };
  return items.length > LIST_LIMIT
    ? { items: items.slice(0, LIST_LIMIT), note: `一共 ${items.length} 条，只列了前面的` }
    : { items };
}
function personTeams(id: string, of: Board["of"], isIn: (list: Person[]) => boolean) {
  return of("team").flatMap(({ config, data }) =>
    data.teams
      .filter((team) => !team.hidden && isIn(team.members))
      .map((team) => ({
        name: team.name,
        recruiting: team.recruiting,
        leader: team.leader_id === id,
        size: team.members.length,
        max_size: config.max_size,
      })),
  );
}
type ToolContext = {
  tool: (contract: ToolDefinition, run: (board: Board, input: unknown) => unknown) => AgentTool;
  clock: () => Date;
};
function scheduleTool({ tool, clock }: ToolContext) {
  return tool(activitySchedule, ({ of }, input) => {
    const { when, text } = ActivityScheduleArgs.parse(input);
    const now = clock();
    const boards = of("schedule");
    const all = boards
      .flatMap(({ config, data }) =>
        config.items.map(({ id, ...item }) => {
          const started = passed(item.starts_at, now);
          // 没写结束时间的，按一小时算
          const end = item.ends_at ?? new Date(Date.parse(item.starts_at) + 3_600_000);
          const ended = passed(typeof end === "string" ? end : end.toISOString(), now);
          const status = ended ? "past" : started ? "now" : "upcoming";
          return { ...item, status, favorite: data.favorites.includes(id) };
        }),
      )
      .filter((item) => matches(text, item.title, item.speaker, item.track, item.description))
      .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
    const wanted = {
      all,
      now: all.filter((item) => item.status === "now"),
      next: all.filter((item) => item.status === "upcoming").slice(0, NEXT_LIMIT),
      favorites: all.filter((item) => item.favorite),
    }[when];
    return { now: now.toISOString(), ...limited(wanted, boards.length > 0, "日程") };
  });
}

function teamTool({ tool, clock }: ToolContext) {
  return tool(activityTeams, ({ of }, input) => {
    const { text, joinable_only: joinable } = ActivityTeamsArgs.parse(input);
    const now = clock();
    const boards = of("team");
    const teams = boards
      .flatMap(({ open, config, data }) =>
        data.teams
          .filter((team) => !team.hidden)
          .map((team) => ({
            id: team.id,
            name: team.name,
            recruiting: team.recruiting,
            members: people(team.members),
            max_size: config.max_size,
            closes_at: config.closes_at,
            joinable:
              open &&
              !passed(config.closes_at, now) &&
              data.my_team_id !== team.id &&
              team.members.length < config.max_size,
            mine: data.my_team_id === team.id,
            applied: data.applied.includes(team.id),
          })),
      )
      .filter((team) => (!joinable || team.joinable) && matches(text, team.name, team.recruiting));
    const { items, note } = limited(teams, boards.length > 0, "组队");
    const joined = boards.some(({ data }) => data.my_team_id);
    const already = joined ? "用户已经在一支队伍里，要加入别的队伍得先退出" : undefined;
    return { teams: items, note: [note, already].filter(Boolean).join("；") || undefined };
  });
}

function projectTool({ tool }: ToolContext) {
  return tool(activityProjects, ({ of }, input) => {
    const { text } = ActivityProjectsArgs.parse(input);
    const boards = of("board");
    const projects = boards
      .flatMap(({ data }) => data.entries)
      .filter((entry) => matches(text, entry.title, entry.summary, entry.by))
      .map(({ id, title, summary, by, members, mine }) => ({
        id,
        title,
        summary,
        by,
        members: people(members),
        mine,
      }));
    const { items, note } = limited(projects, boards.length > 0, "项目看板");
    return { projects: items, note };
  });
}

function contestTool({ tool, clock }: ToolContext) {
  return tool(activityContest, ({ of }) => {
    const boards = new Set(
      of("board")
        .filter((board) => board.open)
        .map((board) => board.id),
    );
    const contests = of("contest").map(({ title, open, links, config, data }) => ({
      name: title,
      open:
        open &&
        !!links.entries &&
        boards.has(links.entries) &&
        !data.published_at &&
        !contestTiming(config, clock()),
      closes_at: config.closes_at,
      tracks: config.tracks,
      criteria: config.criteria.map((item) => `${item.name}（满分 ${item.max}）`),
      votes_per_person: config.audience_votes,
      entry_count: data.entries.length,
      // 主办方自己问时 results 是实时汇总，没公布前一样不给
      results: data.published_at
        ? (data.results ?? []).map(({ title, by, track, rank, votes }) => ({
            title,
            by,
            track,
            rank,
            votes,
          }))
        : null,
    }));
    return { contests, ...(contests.length ? {} : { note: "这场活动没有开比赛" }) };
  });
}

function gamesTool({ tool, clock }: ToolContext) {
  return tool(activityGames, ({ of }) => {
    const now = clock();
    const tasks = of("tasks")
      .filter((item) => item.open && !passed(item.config.closes_at, now))
      .flatMap(({ config, data }) =>
        config.tasks.map((task) => ({
          title: task.title,
          description: task.description,
          how: HOW[task.verify],
          closes_at: config.closes_at,
          done: Boolean(data.done[task.id]),
        })),
      );
    const lotteries = of("lottery")
      .filter((item) => item.open)
      .map(({ title, config, data }) => ({
        name: title,
        eligible: data.eligible,
        prizes: config.prizes.map((prize) => ({
          name: prize.name,
          count: prize.count,
          winners: data.winners.filter((w) => w.prize_id === prize.id).map((w) => w.name),
        })),
      }));
    const empty = !tasks.length && !lotteries.length;
    return { tasks, lotteries, ...(empty ? { note: "当前没有打卡任务或抽奖可参加" } : {}) };
  });
}

function mineTool({ tool }: ToolContext) {
  return tool(activityMine, ({ of }) => ({
    checkins: of("checkin").map(({ title, data }) => ({ name: title, at: data.checked_in_at })),
    favorites: of("schedule").flatMap(({ config, data }) =>
      config.items.filter((item) => data.favorites.includes(item.id)).map((item) => item.title),
    ),
    teams: of("team").flatMap(({ config, data }) =>
      data.teams
        .filter((team) => !team.hidden && team.id === data.my_team_id)
        .map((team) => ({
          name: team.name,
          recruiting: team.recruiting,
          size: team.members.length,
          max_size: config.max_size,
        })),
    ),
    applied_teams: of("team").flatMap(({ data }) =>
      data.teams
        .filter((team) => !team.hidden && data.applied.includes(team.id))
        .map((team) => team.name),
    ),
    projects: of("board").flatMap(({ data }) =>
      data.entries.filter((entry) => entry.mine).map(({ title, summary }) => ({ title, summary })),
    ),
    tasks: of("tasks").map(({ title, config, data }) => ({
      name: title,
      done: config.tasks.filter((task) => data.done[task.id]).length,
      total: config.tasks.length,
    })),
  }));
}

function personTool({ tool }: ToolContext) {
  return tool(activityPerson, ({ of }, input) => {
    const { id } = ActivityPersonArgs.parse(input);
    const isIn = (list: Person[]) => list.some((member) => member.user_id === id);
    const teams = personTeams(id, of, isIn);
    const entries = of("board").flatMap(({ data }) =>
      data.entries.filter((entry) => isIn(entry.members)),
    );
    const mine = new Set(entries.map((entry) => entry.id));
    const results = of("contest").flatMap(({ data }) =>
      data.published_at
        ? (data.results ?? [])
            .filter((row) => mine.has(row.entry_id))
            .map(({ title, track, rank }) => ({ title, track, rank }))
        : [],
    );
    const prizes = of("lottery").flatMap(({ config, data }) =>
      data.winners
        .filter((winner) => winner.user_id === id)
        .flatMap((winner) => config.prizes.find((p) => p.id === winner.prize_id)?.name ?? []),
    );
    const projects = entries.map((entry) => ({
      title: entry.title,
      summary: entry.summary,
      made_by: entry.members.length,
      team_name: entry.team_id ? entry.by : null,
    }));
    const empty = !teams.length && !projects.length && !prizes.length;
    return {
      teams,
      projects,
      results,
      prizes,
      ...(empty ? { note: "TA 在本场还没有公开的记录" } : {}),
    };
  });
}

/** 本人可复查自己的记录，助手不能提前给出尚未开放的任务和作品。 */
function byKind(items: ActivityView[], contract: ToolDefinition, now: Date): Board["of"] {
  const available =
    contract === activityMine
      ? items
      : items.filter((item) => availableToAssistant(item.kind, item.config, now));
  return <Kind extends ActivityKind>(kind: Kind) =>
    available.filter((item): item is Of<Kind> => item.kind === kind);
}

type SignupChecks = Pick<InternalApi<typeof SIGNUP_INTERNAL>, "matchEvent"> &
  Partial<Pick<InternalApi<typeof SIGNUP_INTERNAL>, "standing">>;

async function toolEvent(signups: SignupChecks, { userId, eventId }: Delegation) {
  if (eventId === undefined) return (await signups.matchEvent({ user_id: userId })).event_id;
  // 旧服务缺少按场核验能力时，不能借用默认活动的名单和日程。
  const current = await signups.standing?.({
    user_id: userId,
    event_id: eventId,
    verify_event: true,
  });
  const proof = current?.standing?.event;
  if (!proof || proof.id !== eventId || proof.ended !== false || !proof.admission_id) return null;
  return proof.id;
}

export function createActivityTools(
  events: Pick<InternalApi<typeof EVENT_INTERNAL>, "hosts">,
  signups: SignupChecks,
  activity: Pick<ReturnType<typeof createActivityService>, "list">,
  clock: () => Date,
): AgentTool[] {
  function tool(contract: ToolDefinition, run: (board: Board, input: unknown) => unknown) {
    return agentTool(contract, async (owner: Delegation, input) => {
      const { userId } = owner;
      try {
        const eventId = await toolEvent(signups, owner);
        if (!eventId) return { error: "用户现在没有参加活动" };
        const { items } = await activity.list(userId, eventId);
        const board: Board = { userId, eventId, of: byKind(items, contract, clock()) };
        return forModel(contract.output.parse(await run(board, contract.input.parse(input ?? {}))));
      } catch (error) {
        if (error instanceof AppError) return { error: error.message };
        throw error;
      }
    });
  }
  const context = { clock, tool };
  return [
    scheduleTool(context),
    teamTool(context),
    projectTool(context),
    contestTool(context),
    gamesTool(context),
    mineTool(context),
    personTool(context),
    tool(activityOrganizer, ({ userId, eventId }) =>
      events.hosts({ user_id: userId, event_id: eventId }),
    ),
  ];
}
