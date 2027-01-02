/**
 * 项目看板：提交和展示项目。接了组队板块时按队伍提交（队里任何人都能改），没接就按个人。
 * 每次提交记下当时的队员，之后队伍变动不影响已经提交的项目。
 */
import { BoardConfig, Uuid, type BoardData } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { projectCards } from "./cards/entities";
import type { ActivityModule, ModuleContext } from "./framework";
import { rejectContacts } from "./text";
import { assertOpened, isUpcoming } from "./opening";

interface Entry {
  title: string;
  summary: string;
  gaps?: string[];
  url: string;
  owner: string;
  team_id: string | null;
  team_name: string | null;
  members: string[];
  formerAuthors?: string[];
  updated_at: string;
}

export interface BoardState {
  entries: Record<string, Entry>;
}

const submit = z.object({
  title: z.string().trim().min(1).max(40),
  summary: z.string().trim().max(500),
  gaps: z.array(z.string().trim().min(1).max(30)).max(8).optional(),
  /** 只收网页链接 */
  url: z.union([z.literal(""), z.url({ protocol: /^https?$/ }).max(300)]),
});
const remove = z.object({ entry_id: Uuid });

function openForSubmission(config: BoardConfig, now: Date) {
  return !config.closes_at || now.getTime() < Date.parse(config.closes_at);
}

function requireOpen({ config, now }: Context) {
  assertOpened({ config, now }, "项目提交");
  if (!openForSubmission(config, now))
    throw new AppError("conflict", "项目提交已经截止，请联系主办方");
}

/** 项目里还有人在场才展示和参赛；全员退出或被移出的先收起来，放回来就恢复 */
export function shown(state: BoardState, present: ReadonlyMap<string, unknown>) {
  return Object.entries(state.entries).flatMap(([id, entry]) => {
    const staying = entry.members.filter((userId) => present.has(userId));
    if (!staying.length) return [];
    const owner = staying.includes(entry.owner) ? entry.owner : staying[0]!;
    return [[id, { ...entry, owner }] as const];
  });
}

/** 项目保留交件时的成员快照。之后只有当前队员能继续编辑团队作品 */
const owns = (entry: Entry, userId: string, teamId: string | undefined) =>
  entry.team_id ? entry.team_id === teamId : entry.owner === userId;

/** 署名只展示本次交件。已经署过名的人即使后来离队，仍不可给这件作品投票和打分。 */
function formerAuthors(previous: Entry | undefined, members: string[]) {
  if (!previous) return undefined;
  const contributors = new Set([
    previous.owner,
    ...previous.members,
    ...(previous.formerAuthors ?? []),
  ]);
  for (const current of members) contributors.delete(current);
  return contributors.size ? [...contributors] : undefined;
}

type Context = ModuleContext<BoardConfig, BoardState>;

/** 交件快照中的成员和新加入的当前队员都不能以管理身份撤下这份作品。 */
function mayModerate({ actor, upstream, state }: Context, entryId: string, replaying = false) {
  const entry = state.entries[entryId];
  if (actor.role !== "organizer") return false;
  if (!entry) return replaying;
  if (entry.members.includes(actor.userId)) return false;
  const team = upstream.teams?.find((t) => t.members.includes(actor.userId));
  return !owns(entry, actor.userId, team?.id);
}

export const board: ActivityModule<BoardConfig, BoardState> = {
  kind: "board",
  cards: projectCards,
  version: 1,
  title: "项目看板",
  provides: ["entries"],
  needs: { teams: "teams" },
  config: BoardConfig,
  defaultConfig: () => ({ closes_at: null }),
  initialState: () => ({ entries: {} }),
  linksLocked: (state) => Object.keys(state.entries).length > 0,
  provide: {
    async entries({ state, members }) {
      return shown(state, await members())
        .sort(([, a], [, b]) => a.title.localeCompare(b.title, "zh-CN"))
        .map(([id, { title, summary, team_name, team_id, owner, members }]) => ({
          id,
          title,
          summary,
          team_name,
          team_id: team_name ? team_id : null,
          owner,
          members,
        }));
    },
  },
  actions: {
    submit: {
      input: submit,
      roles: ["organizer", "member"],
      afterEnd: false,
      whenClosed: "nobody",
      checkAvailability: requireOpen,
      apply({ state, actor, now, upstream }, input: z.infer<typeof submit>) {
        rejectContacts(input.title, input.summary, ...(input.gaps ?? []));
        const team = upstream.teams?.find((t) => t.members.includes(actor.userId));
        if (upstream.teams && !team) {
          throw new AppError("conflict", "按队伍提交：先建队或加入一支队伍");
        }
        const existing = Object.entries(state.entries).find(([, entry]) =>
          owns(entry, actor.userId, team?.id),
        );
        const members = team?.members ?? [actor.userId];
        const entry: Entry = {
          ...input,
          gaps: input.gaps ? [...new Set(input.gaps)] : (existing?.[1].gaps ?? []),
          owner: actor.userId,
          team_id: team?.id ?? null,
          team_name: team?.name ?? null,
          members,
          formerAuthors: formerAuthors(existing?.[1], members),
          updated_at: now.toISOString(),
        };
        return { entries: { ...state.entries, [existing?.[0] ?? randomUUID()]: entry } };
      },
    },
    remove: {
      input: remove,
      roles: ["organizer", "member"],
      afterEnd: false,
      whenClosed: "nobody",
      mayModerate: (context, { entry_id }: z.infer<typeof remove>, replaying) =>
        mayModerate(context, entry_id, replaying),
      checkAvailability: requireOpen,
      apply({ state, actor, upstream }, { entry_id }: z.infer<typeof remove>) {
        const entry = Object.hasOwn(state.entries, entry_id) ? state.entries[entry_id] : undefined;
        if (!entry) return state;
        if (actor.role !== "organizer") {
          const team = upstream.teams?.find((t) => t.members.includes(actor.userId));
          if (!owns(entry, actor.userId, team?.id)) {
            throw new AppError("forbidden", "只能撤回自己的项目");
          }
        }
        const { [entry_id]: _removed, ...entries } = state.entries;
        return { entries };
      },
    },
  },
  async report({ state, names }) {
    const entries = Object.values(state.entries);
    const cards = await names([...new Set(entries.flatMap((entry) => entry.members))]);
    return {
      metrics: [{ label: "提交的项目", value: String(entries.length) }],
      table: {
        columns: ["项目", "队伍", "成员", "简介", "链接", "项目缺口", "最后修改"],
        rows: entries.map((entry) => [
          entry.title,
          entry.team_name ?? "",
          entry.members.map((id) => cards.get(id) ?? "已注销").join("、"),
          entry.summary,
          entry.url,
          (entry.gaps ?? []).join("、"),
          entry.updated_at,
        ]),
      },
    };
  },
  async view({ state, actor, names, upstream, members }): Promise<BoardData> {
    const mine = upstream.teams?.find((t) => t.members.includes(actor.userId));
    const entries = shown(state, await members());
    const cards = await names([...new Set(entries.flatMap(([, entry]) => entry.members))]);
    return {
      by_team: Boolean(upstream.teams),
      entries: entries
        .map(([id, entry]) => ({
          id,
          title: entry.title,
          summary: entry.summary,
          gaps: entry.gaps ?? [],
          url: entry.url,
          by: entry.team_name ?? cards.get(entry.owner) ?? "已注销",
          team_id: entry.team_name ? entry.team_id : null,
          members: entry.members.map((userId) => ({
            user_id: userId,
            display_name: cards.get(userId) ?? "已注销",
          })),
          updated_at: entry.updated_at,
          mine: owns(entry, actor.userId, mine?.id),
        }))
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
    };
  },
  attachments(context, entryId, present) {
    const { state, config, actor, now, upstream } = context;
    const entry = Object.hasOwn(state.entries, entryId) ? state.entries[entryId] : undefined;
    if (!entry || !entry.members.some((id) => present.has(id))) return null;
    const team = upstream.teams?.find((t) => t.members.includes(actor.userId));
    const writable =
      !isUpcoming(config, now) &&
      openForSubmission(config, now) &&
      (actor.role === "organizer" || owns(entry, actor.userId, team?.id));
    return {
      writable,
      mayModerate: mayModerate(context, entryId),
      team_name: entry.team_name,
      deadline: config.closes_at,
    };
  },
  forget(state, userId) {
    const entries: BoardState["entries"] = {};
    for (const [id, entry] of Object.entries(state.entries)) {
      const members = entry.members.filter((member) => member !== userId);
      if (!members.length) continue;
      entries[id] = {
        ...entry,
        members,
        owner: entry.owner === userId ? members[0]! : entry.owner,
        formerAuthors: entry.formerAuthors?.filter((id) => id !== userId),
      };
    }
    return { entries };
  },
};
