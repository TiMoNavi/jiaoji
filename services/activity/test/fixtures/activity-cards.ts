import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import type {
  ActivityCardsRequest,
  ActivityTeamRequest,
  ActivityKind,
  ScheduleItem,
  TaskItem,
} from "@jiaoji/schema";
import { vi } from "vitest";
import { contest } from "../../src/contest";
import { createActivityCards } from "../../src/cards";
import { decision, makeTeam, moderationRoom, project, report } from "./moderation";

export const audienceContest = { ...contest.defaultConfig(), scoring: "audience" };

export function cardRoom(db: Db) {
  const room = moderationRoom(db);
  const { id, roles, reporter } = room;
  const published = new Set(roles.keys());
  const publishedUserIds = vi.fn(async ({ ids }: { ids: string[] }) => ({
    ids: ids.filter((user) => published.has(user)),
    public_ids: [] as string[],
  }));
  const gates = vi.fn(async ({ event_ids }: { event_ids?: string[] }) => ({
    events: room.gates.filter((gate) => event_ids?.includes(gate.id)),
  }));
  const api = createActivityCards(db, room.signups, { gates }, () => new Date(room.now));
  const viewer = (user_id: string = reporter) => ({ event_id: id, user_id });
  return {
    ...room,
    api,
    reader: withPublications(api, roles, publishedUserIds),
    viewer,
    published,
    publishedUserIds,
    gateLookup: gates,
    ...operations(room),
  };
}

function withPublications(
  api: ReturnType<typeof createActivityCards>,
  roles: Map<string, string>,
  publishedUserIds: (input: { ids: string[] }) => Promise<{ ids: string[] }>,
) {
  return {
    ...api,
    async cards(input: ActivityCardsRequest) {
      const { targets } = await api.publicationTargets(input);
      const { ids } = await publishedUserIds({ ids: targets.map((row) => row.user_id) });
      return api.cards({ ...input, published: targets.filter((row) => ids.includes(row.user_id)) });
    },
    async teamContext(input: ActivityTeamRequest) {
      const { user_id } = input;
      const admission_id = roles.get(user_id);
      const { ids } = await publishedUserIds({ ids: [user_id] });
      const published = admission_id && ids.includes(user_id) ? [{ user_id, admission_id }] : [];
      return api.teamContext({ ...input, published });
    },
  };
}

function operations(room: ReturnType<typeof moderationRoom>) {
  const { id, host, reporter, service } = room;
  const add = (kind: ActivityKind, config?: unknown, links?: Record<string, string>) =>
    service.create(host, id, { kind, config, links });
  const configure = (board: string, version: number, config: unknown) =>
    service.update(host, id, board, { version, config });
  const setOpen = (board: string, version: number, open: boolean) =>
    service.update(host, id, board, { version, open });
  const hide = async (input: ReturnType<typeof report>) => {
    const item = await room.submit(reporter, input);
    await room.decide(host, item.id, decision("hide"));
  };

  return { add, configure, setOpen, hide };
}

export type CardRoom = ReturnType<typeof cardRoom>;

export async function submitted(room: CardRoom) {
  const team = await makeTeam(room);
  const board = await room.add("board", undefined, { teams: team.activity_id });
  const created = await room.act(room.leader, board.id, "submit", {
    ...project,
    gaps: ["环境设计"],
  });
  if (created.kind !== "board") throw Error("作品未提交");
  const target = report("project", board.id, created.data.entries[0]!.id);
  const context = (user: string = room.leader) => ({
    ...room.viewer(user),
    activity_id: team.activity_id,
    team_id: team.target_id,
  });
  return { team, board, target, context };
}

export function at(room: CardRoom, minutes: number) {
  return new Date(room.now.getTime() + minutes * 60_000).toISOString();
}

export function session(room: CardRoom, track: string, start: number, end: number): ScheduleItem {
  return {
    id: randomUUID(),
    title: track + "工作坊",
    starts_at: at(room, start),
    ends_at: at(room, end),
    track,
    location: track + "展桌",
    speaker: "舒水",
    description: "尝试不同材料",
  };
}

export function task(verify: TaskItem["verify"]): TaskItem {
  return { id: randomUUID(), verify, title: "拼贴" + verify, description: "完成一件纸艺作品" };
}
