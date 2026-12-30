/**
 * 项目看板：提交和展示项目。接了组队板块时按队伍提交（队里任何人都能改），没接就按个人。
 * 每次提交记下当时的队员，之后队伍变动不影响已经提交的项目。
 */
import { blockDefinition, BoardConfig, Uuid, IsoDateTime, type BoardData } from "@jiaoji/schema";
import type { Row } from "../../service/types";
import type { RecordRow } from "../../moderation/records";
import { AppError } from "@jiaoji/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { authorship, poster, contribution, retained } from "./authorship";
import { projectCards } from "../../cards/modules/board";
import type { ActivityModule, ModuleContext } from "../../framework";
import { rejectContacts } from "../../text";
import { assertOpened, isUpcoming } from "../../opening";

interface Entry {
  tagline?: string;
  progress?: string;
  posterAdmissions?: Record<string, string>;
  posterMemberships?: Record<string, string>;
  contributions?: Record<string, { admission: string; description: string }>;
  title: string;
  summary: string;
  gaps?: string[];
  url: string;
  owner: string;
  team_id: string | null;
  team_name: string | null;
  members: string[];
  admissions?: Record<string, string>;
  formerAuthors?: string[];
  updated_at: string;
}

export interface BoardState {
  entries: Record<string, Entry>;
}

const submit = z.strictObject({
  expected_user_id: Uuid.optional(),
  expected_entry_id: Uuid.nullable().optional(),
  expected_team_id: Uuid.nullable().optional(),
  expected_updated_at: IsoDateTime.optional(),
  tagline: z.string().trim().max(80).optional(),
  progress: z.string().trim().max(200).optional(),
  title: z.string().trim().min(1).max(40),
  summary: z.string().trim().max(500),
  gaps: z.array(z.string().trim().min(1).max(30)).max(8).optional(),
  /** 只收网页链接 */
  url: z.union([z.literal(""), z.url({ protocol: /^https?$/ }).max(300)]),
});
const remove = z.object({ entry_id: Uuid });

function different(expected: string | null | undefined, actual?: string) {
  if (expected === undefined) return false;
  return (expected?.toLowerCase() ?? null) !== (actual?.toLowerCase() ?? null);
}

/** 本人刚确认的草稿只应覆盖这一份作品。核对号不写进公开作品。 */
function submission(context: Context, raw: z.infer<typeof submit>) {
  const { state, actor, upstream, admissions } = context;
  const { expected_user_id, expected_team_id, expected_entry_id, expected_updated_at, ...input } =
    raw;
  if (different(expected_user_id, actor.userId))
    throw new AppError("conflict", "登录账号已变化，请重新核对作品");
  const team = upstream.teams?.find((t) => t.members.includes(actor.userId));
  if (upstream.teams && !team) throw new AppError("conflict", "按队伍提交：先建队或加入一支队伍");
  const existing = Object.entries(state.entries).find(([, entry]) =>
    owns(entry, actor.userId, team?.id, admissions),
  );
  if (
    different(expected_team_id, team?.id) ||
    different(expected_entry_id, existing?.[0]) ||
    (expected_updated_at !== undefined && existing?.[1].updated_at !== expected_updated_at)
  )
    throw new AppError("conflict", "队伍或作品已更新，请重新打开后核对");
  return { team, existing, input };
}

function openForSubmission(config: BoardConfig, now: Date) {
  return !config.closes_at || now.getTime() < Date.parse(config.closes_at);
}

function requireOpen({ config, now }: Context) {
  assertOpened({ config, now }, "项目提交");
  if (!openForSubmission(config, now))
    throw new AppError("conflict", "项目提交已经截止，请联系主办方");
}

function belongs(entry: Entry, id: string, admissions: ReadonlyMap<string, string>) {
  const admission = entry.admissions?.[id];
  return !admission || admission === admissions.get(id);
}

/** 旧作品没有入场号，沿用名单检查。新作品不能因重新入场而恢复旧署名和编辑权。 */
export function shown(
  state: BoardState,
  present: ReadonlyMap<string, unknown>,
  admissions: ReadonlyMap<string, string>,
  keepHistory = false,
) {
  return Object.entries(state.entries).flatMap(([id, entry]) => {
    const staying = entry.members.filter(
      (userId) => present.has(userId) && belongs(entry, userId, admissions),
    );
    // 重入不替旧队伍恢复署名。仅在作品墙保留原公开作品，不能借此参赛、编辑或取附件。
    if (
      !staying.length &&
      !(keepHistory && entry.team_id && entry.members.some((id) => present.has(id)))
    )
      return [];
    const owner = staying.includes(entry.owner) ? entry.owner : (staying[0] ?? "");
    return [[id, { ...entry, owner, members: staying }] as const];
  });
}

/** 项目保留交件时的成员快照。之后只有当前队员能继续编辑团队作品 */
const owns = (
  entry: Entry,
  userId: string,
  teamId: string | undefined,
  admissions: Context["admissions"],
) =>
  entry.team_id
    ? entry.team_id === teamId
    : entry.owner === userId && belongs(entry, userId, admissions);

async function visibleEntries(context: Context, teamId?: string) {
  const { actor, open, config, now, state, members, admissions } = context;
  const manager = actor.role === "organizer" && !actor.purpose;
  const waiting = !manager && isUpcoming(config, now);
  if ((!open && !manager) || (waiting && actor.purpose)) return [];
  const entries = shown(state, await members(), admissions, !actor.purpose);
  if (!waiting) return entries;
  // 改期只保留本次入场的交件记录。后来才入队或已经换队的人不能提前查阅。
  return entries.filter(
    ([, entry]) =>
      entry.members.includes(actor.userId) && owns(entry, actor.userId, teamId, admissions),
  );
}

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
function mayModerate(
  { actor, upstream, state, admissions }: Context,
  entryId: string,
  replaying = false,
) {
  const entry = state.entries[entryId];
  if (actor.role !== "organizer") return false;
  if (!entry) return replaying;
  if (entry.members.includes(actor.userId)) return false;
  const team = upstream.teams?.find((t) => t.members.includes(actor.userId));
  return !owns(entry, actor.userId, team?.id, admissions);
}

function removeFromBoard(row: Row, report: RecordRow) {
  const { entries } = row.state as BoardState;
  if (report.targetKind === "project") {
    if (row.id !== report.activityId || !entries[report.targetId]) return false;
    delete entries[report.targetId];
    return true;
  }
  if (row.links.teams !== report.activityId) return false;
  let changed = false;
  for (const entry of Object.values(entries)) {
    if (entry.team_id !== report.targetId) continue;
    entry.team_name = null;
    changed = true;
  }
  return changed;
}

const details = blockDefinition("board");
const board: ActivityModule<BoardConfig, BoardState> = {
  kind: "board",
  cards: projectCards,
  version: details.version,
  title: details.title,
  provides: [...details.provides],
  needs: { ...details.needs },
  copySettings: () => ({ closes_at: null }),
  reportable(row, kind, id, members) {
    return (
      kind === "project" &&
      shown(row.state as BoardState, members.roles, members.admissions).some(
        ([entry]) => entry === id,
      )
    );
  },
  redact: removeFromBoard,
  config: BoardConfig,
  defaultConfig: () => ({ closes_at: null }),
  initialState: () => ({ entries: {} }),
  linksLocked: (state) => Object.keys(state.entries).length > 0,
  provide: {
    async entries({ state, members, admissions }) {
      return shown(state, await members(), admissions)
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
    poster,
    contribution,
    submit: {
      input: submit,
      roles: ["organizer", "member"],
      afterEnd: false,
      whenClosed: "nobody",
      checkAvailability: requireOpen,
      apply(context, raw: z.infer<typeof submit>) {
        const { state, actor, now, admissions } = context;
        const { team, existing, input } = submission(context, raw);
        rejectContacts(
          input.title,
          input.tagline ?? "",
          input.progress ?? "",
          input.summary,
          ...(input.gaps ?? []),
        );
        const members = team?.members ?? [actor.userId];
        const entry: Entry = {
          ...input,
          tagline: input.tagline ?? existing?.[1].tagline,
          progress: input.progress ?? existing?.[1].progress,
          ...retained(existing?.[1], members, admissions),
          gaps: input.gaps ? [...new Set(input.gaps)] : (existing?.[1].gaps ?? []),
          owner: actor.userId,
          team_id: team?.id ?? null,
          team_name: team?.name ?? null,
          members,
          admissions: Object.fromEntries(
            members.flatMap((id) => (admissions.has(id) ? [[id, admissions.get(id)!]] : [])),
          ),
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
      apply({ state, actor, upstream, admissions }, { entry_id }: z.infer<typeof remove>) {
        const entry = Object.hasOwn(state.entries, entry_id) ? state.entries[entry_id] : undefined;
        if (!entry) return state;
        if (actor.role !== "organizer") {
          const team = upstream.teams?.find((t) => t.members.includes(actor.userId));
          if (!owns(entry, actor.userId, team?.id, admissions)) {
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
  async view(context): Promise<BoardData> {
    const { actor, names, upstream, admissions } = context;
    const mine = upstream.teams?.find((t) => t.members.includes(actor.userId));
    const entries = await visibleEntries(context, mine?.id);
    if (!entries.length) return { entries: [], by_team: Boolean(upstream.teams) };
    const cards = await names([...new Set(entries.flatMap(([, entry]) => entry.members))]);
    return {
      by_team: Boolean(upstream.teams),
      entries: entries
        .map(([id, entry]) => {
          const people = entry.members.map((user_id) => ({
            user_id,
            display_name: cards.get(user_id) ?? "已注销",
          }));
          return {
            id,
            tagline: entry.tagline,
            progress: entry.progress,
            title: entry.title,
            summary: entry.summary,
            gaps: entry.gaps ?? [],
            url: entry.url,
            by: entry.team_name ?? cards.get(entry.owner) ?? "已注销",
            team_id: entry.team_name ? entry.team_id : null,
            members: people,
            ...authorship(context, entry, people),
            updated_at: entry.updated_at,
            mine: entry.members.length > 0 && owns(entry, actor.userId, mine?.id, admissions),
          };
        })
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
    };
  },
  attachmentPolicy: {
    closeForManagers: false,
    recheck: false,
    label: "项目提交",
    missing: "项目已撤下，请刷新看板",
    ended: "活动或项目提交已截止，请联系主办方",
    forbidden: "只有本人或当前队员可上传，请确认项目和组队状态",
    removeForbidden: "只能在截止前撤下自己的附件",
  },
  attachments(context, entryId, present, writing) {
    const { state, config, actor, now, upstream, admissions } = context;
    const entry = Object.hasOwn(state.entries, entryId) ? state.entries[entryId] : undefined;
    if (writing && entry && !belongs(entry, actor.userId, admissions))
      throw new AppError("forbidden", "入场身份已变化，请核对作品后再上传");
    if (!entry || !entry.members.some((id) => present.has(id) && belongs(entry, id, admissions)))
      return null;
    const team = upstream.teams?.find((t) => t.members.includes(actor.userId));
    const writable =
      !isUpcoming(config, now) &&
      openForSubmission(config, now) &&
      (actor.role === "organizer" || owns(entry, actor.userId, team?.id, admissions));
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
      const { [userId]: _gone, ...admissions } = entry.admissions ?? {};
      entries[id] = {
        ...entry,
        members,
        admissions,
        ...retained(entry, members, new Map(Object.entries(admissions))),
        owner: entry.owner === userId ? members[0]! : entry.owner,
        formerAuthors: entry.formerAuthors?.filter((id) => id !== userId),
      };
    }
    return { entries };
  },
};

export default board;
