/**
 * 组队：建队、写招募要求、申请、队长同意、退出。一个板块里每人最多在一支队伍。
 * 同意和拒绝只能由人在界面上点；主办方能移出成员和解散队伍。
 */
import { blockDefinition, TeamConfig, Uuid, type EventRole } from "@jiaoji/schema";
import { previous } from "../../copy/labels";
import { AppError } from "@jiaoji/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { teamCards } from "../../cards/modules/team";
import type { ActivityModule } from "../../framework";
import { rejectContacts } from "../../text";
import {
  active,
  cancel,
  current,
  ended,
  get,
  leavingHidden,
  put,
  remember,
  teamOf,
  withdrawAll,
  without,
  type Context,
  type State,
  type Team,
} from "../../team/state";
import { teamView } from "../../team/view";
import { poster } from "./poster";
import { pendingId, processed, requestNotice, resultNotice, submit } from "../../team/applications";

function assertLeader(team: Team, actor: Context["actor"], organizerToo = false) {
  if (team.leader === actor.userId || (organizerToo && actor.role === "organizer")) return;
  throw new AppError("forbidden", "只有队长能做这个操作");
}

const name = z.string().trim().min(1).max(30);
const recruiting = z.string().trim().max(200);
const gaps = z
  .array(z.string().trim().min(1).max(30))
  .max(8)
  .transform((items) => [...new Set(items)]);
const create = z.strictObject({
  expected_user_id: Uuid.optional(),
  name,
  recruiting,
  gaps: gaps.optional(),
  idea: z.string().trim().max(200).optional(),
  progress: z.string().trim().max(200).optional(),
});
const update = create
  .partial()
  .extend({ team_id: Uuid })
  .refine(
    ({ team_id: _id, expected_user_id: _owner, ...fields }) =>
      Object.values(fields).some((value) => value !== undefined),
    { message: "请填写队名、想法、进展、招募说明或缺口" },
  );
const apply = z.object({ team_id: Uuid, note: z.string().trim().max(100) });
const byTeam = z.object({ team_id: Uuid });
const byPerson = z.object({ team_id: Uuid, user_id: Uuid });
const decision = byPerson.extend({ application_id: Uuid.optional() });
const memberAction = {
  roles: ["organizer", "member"] as EventRole[],
  afterEnd: false,
  whenClosed: "nobody" as const,
  checkAvailability(context: Context, input: { expected_user_id?: string }) {
    if (
      input?.expected_user_id &&
      input.expected_user_id.toLowerCase() !== context.actor.userId.toLowerCase()
    )
      throw new AppError("conflict", "登录账号已变化，请重新打开组队表单");
    if (ended(context)) throw new AppError("conflict", "组队已经截止");
  },
};

function removeRecruitment(state: State, id: string) {
  const team = state.teams[id];
  if (!team || team.hidden) return false;
  const { leader, members } = team;
  const admissions = Object.fromEntries(
    Object.entries(team.admissions ?? {}).filter(([userId]) => members.includes(userId)),
  );
  state.teams[id] = {
    name: "已撤下队伍",
    hidden: true,
    recruiting: "",
    gaps: [],
    leader,
    members,
    admissions,
    applicants: {},
    applications: {},
  };
  return true;
}

const details = blockDefinition("team");
const team: ActivityModule<TeamConfig, State> = {
  kind: "team",
  cards: teamCards,
  version: details.version,
  title: details.title,
  provides: [...details.provides],
  needs: { ...details.needs },
  copySettings: (value) => ({ max_size: previous(TeamConfig, value).max_size, closes_at: null }),
  reportable(row, kind, id, members) {
    if (kind !== "team") return false;
    const { teams } = active(row.state as State, members.roles, members.admissions);
    return Boolean(teams[id] && !teams[id].hidden);
  },
  redact(row, report) {
    return (
      row.id === report.activityId &&
      report.targetKind === "team" &&
      removeRecruitment(row.state as State, report.targetId)
    );
  },
  config: TeamConfig,
  defaultConfig: () => ({ max_size: 5, closes_at: null }),
  initialState: () => ({ teams: {} }),
  checkChange(state, before, after, { roles, admissions }) {
    if (after.max_size >= before.max_size) return;
    const { teams } = active(state, roles, admissions);
    const largest = Math.max(0, ...Object.values(teams).map((team) => team.members.length));
    if (after.max_size < largest) {
      throw new AppError(
        "conflict",
        `人数最多的队伍已有 ${largest} 人，请先调整成员或提高人数上限`,
      );
    }
  },
  actions: {
    poster,
    create: {
      input: create,
      ...memberAction,
      async apply(context, { expected_user_id: _owner, ...input }: z.infer<typeof create>) {
        const state = await current(context);
        const { userId } = context.actor;
        rejectContacts(
          input.name,
          input.idea ?? "",
          input.progress ?? "",
          input.recruiting,
          ...(input.gaps ?? []),
        );
        if (teamOf(state, userId)) throw new AppError("conflict", "你已经在一支队伍里了");
        const created = { ...input, leader: userId, members: [userId], applicants: {} };
        return put(withdrawAll(state, userId), randomUUID(), remember(created, userId, context));
      },
    },
    update: {
      input: update,
      ...memberAction,
      async apply(
        context,
        { team_id, expected_user_id: _owner, ...fields }: z.infer<typeof update>,
      ) {
        const state = await current(context);
        const target = get(state, team_id);
        assertLeader(target, context.actor);
        rejectContacts(
          fields.name ?? "",
          fields.idea ?? "",
          fields.progress ?? "",
          fields.recruiting ?? "",
          ...(fields.gaps ?? []),
        );
        return put(state, team_id, {
          ...target,
          name: fields.name ?? target.name,
          idea: fields.idea ?? target.idea,
          progress: fields.progress ?? target.progress,
          recruiting: fields.recruiting ?? target.recruiting,
          gaps: fields.gaps ?? target.gaps ?? [],
        });
      },
    },
    apply: {
      input: apply,
      notification: requestNotice,
      ...memberAction,
      async apply(context, { team_id, note }: z.infer<typeof apply>) {
        const state = await current(context);
        const target = get(state, team_id);
        const { userId } = context.actor;
        rejectContacts(note);
        if (teamOf(state, userId)) throw new AppError("conflict", "你已经在一支队伍里了");
        if (target.members.length >= context.config.max_size) {
          throw new AppError("conflict", "这支队伍已经满了");
        }
        return put(state, team_id, submit(target, context, note));
      },
    },
    withdraw: {
      input: byTeam,
      ...memberAction,
      async apply(context, { team_id }: z.infer<typeof byTeam>) {
        const state = await current(context);
        const target = get(state, team_id);
        if (!Object.hasOwn(target.applicants, context.actor.userId)) return context.state;
        return put(state, team_id, cancel(target, context.actor.userId));
      },
    },
    accept: {
      input: decision,
      ...memberAction,
      notification: resultNotice,
      async apply(context, input: z.infer<typeof decision>) {
        const { team_id, user_id } = input;
        const state = await current(context);
        const target = get(state, team_id);
        assertLeader(target, context.actor);
        const id = pendingId(target, input);
        if (teamOf(state, user_id)) throw new AppError("conflict", "这条申请已经失效了");
        if (target.members.length >= context.config.max_size)
          throw new AppError("conflict", "队伍已经满了");
        const cleared = withdrawAll(state, user_id);
        const joined = get(cleared, team_id);
        const updated = { ...joined, members: [...joined.members, user_id] };
        return put(cleared, team_id, processed(updated, context, user_id, id, "accepted"));
      },
    },
    reject: {
      input: decision,
      ...memberAction,
      notification: resultNotice,
      async apply(context, input: z.infer<typeof decision>) {
        const { team_id, user_id } = input;
        const state = await current(context);
        const target = get(state, team_id);
        assertLeader(target, context.actor);
        const id = pendingId(target, input);
        return put(state, team_id, processed(target, context, user_id, id, "rejected"));
      },
    },
    leave: {
      input: byTeam,
      ...memberAction,
      mayExitAfterClosure(state, userId, input) {
        const target = byTeam.safeParse(input);
        return target.success && leavingHidden(state, userId, target.data.team_id);
      },
      async apply(context, { team_id }: z.infer<typeof byTeam>) {
        const state = await current(context);
        const target = get(state, team_id, context.actor.userId);
        if (!target.members.includes(context.actor.userId)) return context.state;
        return put(state, team_id, without(target, context.actor.userId));
      },
    },
    remove: {
      input: byPerson,
      ...memberAction,
      mayModerate: ({ actor }, { user_id }: z.infer<typeof byPerson>) => actor.userId !== user_id,
      async apply(context, { team_id, user_id }: z.infer<typeof byPerson>) {
        const state = await current(context);
        const target = get(state, team_id);
        assertLeader(target, context.actor, true);
        if (!target.members.includes(user_id)) return context.state;
        return put(state, team_id, without(target, user_id));
      },
    },
    disband: {
      input: byTeam,
      ...memberAction,
      mayModerate({ state, actor }, { team_id }: z.infer<typeof byTeam>, replaying) {
        const team = state.teams[team_id];
        return team ? !team.members.includes(actor.userId) : replaying;
      },
      async apply(context, { team_id }: z.infer<typeof byTeam>) {
        const state = await current(context);
        assertLeader(get(state, team_id), context.actor, true);
        return put(state, team_id, null);
      },
    },
  },
  async report({ state, members, admissions }) {
    const present = await members();
    const teams = Object.values(active(state, present, admissions).teams);
    const grouped = new Set(teams.flatMap((item) => item.members));
    const alone = [...present].filter(([id, role]) => role === "member" && !grouped.has(id));
    return {
      metrics: [
        { label: "队伍", value: String(teams.length) },
        { label: "还没组队", value: String(alone.length) },
      ],
    };
  },
  view: teamView,
  provide: {
    async teams({ state, members, admissions }) {
      return Object.entries(active(state, await members(), admissions).teams)
        .filter(([, team]) => !team.hidden)
        .map(([id, t]) => ({
          id,
          name: t.name,
          leader: t.leader,
          members: t.members,
          membership: t.membership,
        }));
    },
  },
  forget(state, userId) {
    let next = state;
    for (const [id, target] of Object.entries(state.teams)) {
      next = put(next, id, without(target, userId));
    }
    return next;
  },
};

export default team;
