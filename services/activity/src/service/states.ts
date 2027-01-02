import { verifyInstance } from "../external/verify";
import { publicSettings } from "./block-policy";
import type { ActivityRuntime } from "./runtime";
import type { Row, Snapshot, Transaction } from "./types";
import type { AnyModule, ModuleContext, Resources } from "../framework";
import {
  blockDefinition,
  Handle,
  type ActivityKind,
  type ActivityView,
  type EventGate,
} from "@jiaoji/schema";
import { MODULES } from "../registry";
import { currentAppointments } from "./judges";
import { notFound, readGate, viewer } from "./permissions";
import { isUpcoming } from "../opening";
import { AppError, type UserCard } from "@jiaoji/server";

/** 本场已入场的人 */
export async function membersOf(
  runtime: { signups: Pick<ActivityRuntime["signups"], "roster"> },
  eventId: string,
  tx?: Transaction,
) {
  const { signups } = runtime;
  const input = { event_id: eventId };
  const { members } = tx ? await signups.roster(input, tx) : await signups.roster(input);
  const roles = new Map(members.map((member) => [member.id, member.role]));
  const admissions = new Map<string, string>();
  for (const member of members) {
    if (member.admission_id) admissions.set(member.id, member.admission_id);
  }
  return { roles, admissions };
}

export async function canViewMembers(runtime: Pick<ActivityRuntime, "events">, eventId: string) {
  return permitsRoster(await readGate(runtime, eventId));
}

export function permitsRoster(event?: EventGate) {
  return event?.status === "published" && ["members", "public"].includes(event.people_visibility);
}

export function sameRoster(before: Snapshot["members"], current: Snapshot["members"]) {
  if (before.roles.size !== current.roles.size) return false;
  for (const [id, role] of before.roles) {
    if (current.roles.get(id) !== role || before.admissions.get(id) !== current.admissions.get(id))
      return false;
  }
  return true;
}

async function verifyReader(
  runtime: ActivityRuntime,
  eventId: string,
  snapshot: Snapshot,
  role: Snapshot["actor"]["role"],
) {
  const { actor, members } = snapshot;
  const admission = members.admissions.get(actor.userId);
  const [current, latest] = await Promise.all([
    viewer(runtime, eventId, actor.userId),
    membersOf(runtime, eventId),
  ]);
  if (
    !admission ||
    admission !== latest.admissions.get(actor.userId) ||
    role !== current.role ||
    !sameRoster(members, latest)
  )
    throw notFound();
  return (actor.role === "organizer" && !actor.purpose) || canViewMembers(runtime, eventId);
}

function posterIdentity(card?: UserCard) {
  if (card?.status !== "active") return;
  const handle = Handle.safeParse(card.handle).data;
  const version = card.avatarUpdatedAt?.getTime();
  // 没有账号图时仍可能有独立的公开画像头像。仅给可制作对应海报的成员提供查找入口。
  const suffix = version && version > 0 ? "?v=" + version : "";
  const avatarUrl = handle ? "/api/avatars/" + handle + suffix : null;
  return { avatarUrl };
}

function participantContext(runtime: ActivityRuntime, snapshot: Snapshot) {
  const { clock, cards } = runtime;
  let identities: ReadonlyMap<string, UserCard> = new Map();

  return {
    actor: snapshot.actor,
    now: clock(),
    members: async () => snapshot.members.roles,
    admissions: snapshot.members.admissions,
    // 昵称归账号服务：只在事务结束后算视图时用
    names: async (ids: string[]) => {
      identities = await cards(ids);
      return new Map([...identities].map(([id, card]) => [id, card.displayName]));
    },
    posterIdentity: (id: string) => posterIdentity(identities.get(id)),
  };
}

/** 算视图和执行动作要用的东西；snapshot.rows 是本场全部板块，用来取上游给的内容 */
export async function context(
  runtime: ActivityRuntime,
  stored: Row,
  snapshot: Snapshot,
): Promise<ModuleContext<never, never> & Pick<Row, "version">> {
  const row = currentAppointments(stored, snapshot.members.admissions);
  const base = participantContext(runtime, snapshot);
  const upstream: Partial<Resources> = {};
  const closedSources = new Set<string>();
  for (const [slot, id] of Object.entries(row.links)) {
    const source = snapshot.rows.find((other) => other.id === id);
    const name = moduleOf(row.kind).needs[slot] as keyof Resources;
    const provide = source && moduleOf(source.kind).provide?.[name];
    if (!source || !provide) continue;
    if (!source.open || isUpcoming(source.config, base.now)) closedSources.add(slot);
    const given = await provide({
      ...base,
      activityId: source.id,
      open: source.open,
      config: source.config as never,
      state: source.state as never,
      upstream: {},
    });
    Object.assign(upstream, { [name]: given });
  }
  moduleOf(row.kind).prepareResources?.(row, snapshot, upstream);
  return {
    ...base,
    activityId: row.id,
    open: row.open,
    version: row.version,
    kindVersion: row.kindVersion,
    closedSources,
    config: row.config as never,
    state: row.state as never,
    upstream,
  };
}

/** 判断资格和汇总用原配置，返回明细时才隐藏管理字段。 */
function settingsForReader(kind: string, context: ModuleContext<unknown, unknown>) {
  const { actor, config } = context;
  const module = moduleOf(kind);
  if (actor.role === "organizer" && !actor.purpose)
    return module.manageSettings ? module.manageSettings(config) : config;
  const definition = blockDefinition(module.kind);
  if (definition.engine !== "native") return publicSettings(config);
  const rules = definition.settings.filter((field) => field.private);
  if (!rules.length || !config || typeof config !== "object") return config;
  const result: Record<string, unknown> = { ...config };
  for (const field of rules) {
    if (field.private === "empty_list") result[field.key] = [];
    else delete result[field.key];
  }
  return result;
}

export async function present(
  runtime: ActivityRuntime,
  row: Row,
  snapshot: Snapshot,
  // 首页按普通成员显示，复核时仍须比对最初查得的实际身份。
  readerRole = snapshot.actor.role,
  // 首页的快照时间固定，授权交付时要重新读取真实时钟。
  liveClock = runtime.clock,
): Promise<ActivityView> {
  const visible = await context(runtime, row, snapshot);
  visible.canViewMembers = () => verifyReader(runtime, row.eventId, snapshot, readerRole);
  visible.verifyInstance = async () => {
    const current = await verifyInstance(runtime, row, snapshot, readerRole, liveClock);
    return current && { state: current.state as never, now: current.now };
  };
  const module = moduleOf(row.kind);
  const data = await module.view(visible);
  if (module.displayFields) {
    const manager = visible.actor.role === "organizer" && !visible.actor.purpose;
    Object.assign(
      data as object,
      module.displayFields(row, snapshot.rows, manager, visible.closedSources),
    );
  }
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    open: row.open,
    version: visible.version,
    links: row.links,
    config: settingsForReader(row.kind, visible),
    data,
  } as ActivityView;
}

export const moduleOf = (kind: string): AnyModule => {
  const found = Object.hasOwn(MODULES, kind) ? MODULES[kind as ActivityKind] : undefined;
  if (!found) throw notFound();
  return found;
};

export function parse(schema: AnyModule["config"], value: unknown) {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new AppError("validation_failed", "请检查填写的内容", result.error.issues);
  }
  return result.data;
}
