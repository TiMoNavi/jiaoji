/**
 * 项目看板：提交和展示项目。接了组队板块时按队伍提交（队里任何人都能改），没接就按个人。
 * 每次提交记下当时的队员，之后队伍变动不影响已经提交的项目。
 */
import { BoardConfig, Uuid, type BoardData } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { ActivityModule } from "./framework";
import { assertBefore, rejectContacts } from "./text";

interface Entry {
  title: string;
  summary: string;
  url: string;
  owner: string;
  team_id: string | null;
  team_name: string | null;
  members: string[];
  updated_at: string;
}

export interface BoardState {
  entries: Record<string, Entry>;
}

const submit = z.object({
  title: z.string().trim().min(1).max(40),
  summary: z.string().trim().max(500),
  /** 只收网页链接 */
  url: z.union([z.literal(""), z.url({ protocol: /^https?$/ }).max(300)]),
});
const remove = z.object({ entry_id: Uuid });

/** 项目里还有人在场才展示和参赛；全员退出或被移出的先收起来，放回来就恢复 */
export function shown(state: BoardState, present: ReadonlyMap<string, unknown>) {
  return Object.entries(state.entries).flatMap(([id, entry]) => {
    const staying = entry.members.filter((userId) => present.has(userId));
    if (!staying.length) return [];
    const owner = staying.includes(entry.owner) ? entry.owner : staying[0]!;
    return [[id, { ...entry, owner }] as const];
  });
}

/** 队伍项目归队里现在的人和最后提交时的人；个人项目归本人 */
const owns = (entry: Entry, userId: string, teamId: string | undefined) =>
  entry.team_id ? entry.team_id === teamId : entry.owner === userId;

export const board: ActivityModule<BoardConfig, BoardState> = {
  kind: "board",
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
      apply({ state, config, actor, now, upstream }, input: z.infer<typeof submit>) {
        assertBefore(config.closes_at, now, "提交");
        rejectContacts(input.title, input.summary);
        const team = upstream.teams?.find((t) => t.members.includes(actor.userId));
        if (upstream.teams && !team) {
          throw new AppError("conflict", "按队伍提交：先建队或加入一支队伍");
        }
        const existing = Object.entries(state.entries).find(([, entry]) =>
          owns(entry, actor.userId, team?.id),
        )?.[0];
        const entry: Entry = {
          ...input,
          owner: actor.userId,
          team_id: team?.id ?? null,
          team_name: team?.name ?? null,
          members: team?.members ?? [actor.userId],
          updated_at: now.toISOString(),
        };
        return { entries: { ...state.entries, [existing ?? randomUUID()]: entry } };
      },
    },
    remove: {
      input: remove,
      roles: ["organizer", "member"],
      apply({ state, config, actor, now, upstream }, { entry_id }: z.infer<typeof remove>) {
        const entry = Object.hasOwn(state.entries, entry_id) ? state.entries[entry_id] : undefined;
        if (!entry) return state;
        if (actor.role !== "organizer") {
          assertBefore(config.closes_at, now, "提交");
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
        columns: ["项目", "队伍", "成员", "简介", "链接", "最后修改"],
        rows: entries.map((entry) => [
          entry.title,
          entry.team_name ?? "",
          entry.members.map((id) => cards.get(id) ?? "已注销").join("、"),
          entry.summary,
          entry.url,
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
  attachments({ state, config, actor, now, upstream }, entryId) {
    const entry = Object.hasOwn(state.entries, entryId) ? state.entries[entryId] : undefined;
    if (!entry) return null;
    const team = upstream.teams?.find((t) => t.members.includes(actor.userId));
    const open = !config.closes_at || now.getTime() < Date.parse(config.closes_at);
    // 截止后锁定；主办方随时能撤下
    const writable = actor.role === "organizer" || (open && owns(entry, actor.userId, team?.id));
    return { writable, team_name: entry.team_name };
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
      };
    }
    return { entries };
  },
};
