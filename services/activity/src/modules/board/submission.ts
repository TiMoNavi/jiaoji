import { type BoardConfig, Uuid, IsoDateTime } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { z } from "zod";
import type { ModuleContext } from "../../framework";
import type { BoardState } from "./index";

type Context = ModuleContext<BoardConfig, BoardState>;
type Entry = BoardState["entries"][string];

export const submit = z.strictObject({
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

export const remove = z.object({
  entry_id: Uuid,
  expected_user_id: Uuid.optional(),
  expected_team_id: Uuid.nullable().optional(),
  expected_updated_at: IsoDateTime.optional(),
});

export function belongs(entry: Entry, id: string, admissions: ReadonlyMap<string, string>) {
  const admission = entry.admissions?.[id];
  return !admission || admission === admissions.get(id);
}

/** 项目保留交件时的成员快照。之后只有当前队员能继续编辑团队作品 */
export const owns = (
  entry: Entry,
  userId: string,
  teamId: string | undefined,
  admissions: Context["admissions"],
) =>
  entry.team_id
    ? entry.team_id === teamId
    : entry.owner === userId && belongs(entry, userId, admissions);

function different(expected: string | null | undefined, actual?: string) {
  if (expected === undefined) return false;
  return (expected?.toLowerCase() ?? null) !== (actual?.toLowerCase() ?? null);
}

type Expected = Pick<z.infer<typeof submit>, "expected_user_id" | "expected_team_id">;

function confirmedTeam({ actor, upstream }: Context, expected: Expected) {
  if (different(expected.expected_user_id, actor.userId))
    throw new AppError("conflict", "登录账号已变化，请重新核对作品");
  const team = upstream.teams?.find((t) => t.members.includes(actor.userId));
  if (different(expected.expected_team_id, team?.id))
    throw new AppError("conflict", "队伍已变化，请重新打开后核对");
  return team;
}

function verifyVersion(entry: Entry | undefined, updatedAt?: string) {
  if (updatedAt !== undefined && entry?.updated_at !== updatedAt)
    throw new AppError("conflict", "作品已更新，请重新打开后核对");
}

/** 混合交件入队后默认交团队作品。只有明确选中自己的个人旧稿才继续单独修改。 */
export function submission(context: Context, raw: z.infer<typeof submit>) {
  const { state, actor, config, upstream, admissions } = context;
  const { expected_user_id, expected_team_id, expected_entry_id, expected_updated_at, ...input } =
    raw;
  const current = confirmedTeam(context, { expected_user_id, expected_team_id });
  if (upstream.teams && !current && !config.allow_solo)
    throw new AppError("conflict", "按队伍提交，请先建队或加入一支队伍");
  const selected = expected_entry_id && state.entries[expected_entry_id.toLowerCase()];
  const personal = config.allow_solo && selected && !selected.team_id;
  const team = personal ? undefined : current;
  const existing = Object.entries(state.entries).find(
    ([, entry]) =>
      (entry.team_id ?? null) === (team?.id ?? null) &&
      owns(entry, actor.userId, team?.id, admissions),
  );
  if (different(expected_entry_id, existing?.[0]))
    throw new AppError("conflict", "队伍或作品已更新，请重新打开后核对");
  verifyVersion(existing?.[1], expected_updated_at);
  return { team, existing, input };
}

export function withdraw(context: Context, input: z.infer<typeof remove>) {
  const { actor, state, admissions } = context;
  const team = confirmedTeam(context, input);
  const id = input.entry_id.toLowerCase();
  const entry = state.entries[id];
  if (!entry) return state;
  const personal = input.expected_user_id !== undefined || input.expected_team_id !== undefined;
  if ((personal || actor.role !== "organizer") && !owns(entry, actor.userId, team?.id, admissions))
    throw new AppError("forbidden", "只能撤回自己的项目");
  verifyVersion(entry, input.expected_updated_at);
  const { [id]: _removed, ...entries } = state.entries;
  return { entries };
}
