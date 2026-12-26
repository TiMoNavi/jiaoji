/**
 * 签到：主办方的屏幕显示定时更换的二维码，成员用手机扫；主办方也能人工补签和撤销。
 * 签到码是按时间窗算的 HMAC，转发出去很快就失效。
 */
import {
  CheckinConfig,
  Uuid,
  type CheckinCode,
  type CheckinData,
  type CheckinSource,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { ActivityModule, ModuleContext } from "./framework";

export const CODE_WINDOW_MS = 30_000;
/** 接受最近几个时间窗：给扫码后打开页面、登录留时间 */
const ACCEPTED_WINDOWS = 4;

interface Attendance {
  at: string;
  by: "scan" | "organizer";
  source?: CheckinSource;
  /** 旧记录没有入场标识，保留原来的成员核验。新记录只认本次入场。 */
  admissionId?: string;
}

interface State {
  secret: string;
  present: Record<string, Attendance>;
}

const sourceLabels: Record<CheckinSource, string> = {
  scan: "扫码",
  staff: "工作人员补签",
  admin: "管理员补签",
  owner: "创建者补签",
  manual: "补签",
};

const newSecret = () => randomBytes(32).toString("base64url");
const hasAttendance = (state: State) => Object.keys(state.present).length > 0;

type CheckinContext = ModuleContext<CheckinConfig, State>;

function currentEntry({ state, admissions }: CheckinContext, id: string) {
  const entry = state.present[id];
  if (entry?.admissionId && entry.admissionId !== admissions.get(id)) return undefined;
  return entry;
}

function requireAdmission(admissions: CheckinContext["admissions"], id: string) {
  const admission = admissions.get(id);
  if (!admission) throw new AppError("conflict", "暂时无法确认本次入场，请刷新后重试");
  return admission;
}

function sourceOf(entry: Attendance): CheckinSource {
  return entry.source ?? (entry.by === "scan" ? "scan" : "manual");
}

function manualSource(actor: CheckinContext["actor"]): CheckinSource {
  if (actor.role !== "organizer") return "staff";
  return actor.participant ? "admin" : "owner";
}

const sign = (secret: string, activityId: string, window: number) =>
  createHmac("sha256", secret).update(`${activityId}:${window}`).digest("base64url").slice(0, 16);

function accepts(secret: string, activityId: string, token: string, now: Date) {
  const current = Math.floor(now.getTime() / CODE_WINDOW_MS);
  const given = Buffer.from(token);
  for (let age = 0; age < ACCEPTED_WINDOWS; age++) {
    const expected = Buffer.from(sign(secret, activityId, current - age));
    if (given.length === expected.length && timingSafeEqual(given, expected)) return true;
  }
  return false;
}

function sessionScope({ activityId, config, upstream }: CheckinContext, supplement = false) {
  const sessions = upstream.sessions;
  if (!config.item_id && !sessions) return activityId;
  const revision = config.item_id ? sessions?.versions.get(config.item_id) : undefined;
  if (revision === undefined || (!supplement && !sessions?.open)) {
    throw new AppError("conflict", "这个场次还不能签到，请联系主办方核对日程和环节");
  }
  // 调场只替换关联会场的码，重开日程则换掉所有旧码。
  return revision ? activityId + ":" + revision : activityId;
}

const scan = z.object({ token: z.string().max(64) });
const mark = z.object({ user_id: Uuid.toLowerCase(), present: z.boolean() });

export const checkin: ActivityModule<CheckinConfig, State> = {
  kind: "checkin",
  version: 1,
  title: "签到",
  provides: ["attendees"],
  needs: { sessions: "sessions" },
  config: CheckinConfig,
  defaultConfig: () => ({ item_id: null }),
  initialState: () => ({ secret: newSecret(), present: {} }),
  linksLocked: hasAttendance,
  checkChange(state, before, after) {
    if (before.item_id !== after.item_id && hasAttendance(state)) {
      throw new AppError("conflict", "已有签到记录，其他环节请新开签到板块");
    }
  },
  onEdit({ state, before, after }) {
    const changed =
      before.open !== after.open ||
      before.links.sessions !== after.links.sessions ||
      before.config.item_id !== after.config.item_id;
    // 重开或换场后旧屏幕上的码立即作废，历史到场记录保留。
    return { state: changed ? { ...state, secret: newSecret() } : state };
  },
  validate(config, upstream) {
    if (!config.item_id) return;
    const items = (upstream.sessions?.config as { items?: { id: string }[] } | undefined)?.items;
    if (!items?.some((item) => item.id === config.item_id)) {
      throw new AppError("validation_failed", "要分场签到，先接入日程并选一个里面的环节");
    }
  },
  actions: {
    scan: {
      input: scan,
      roles: ["member"],
      afterEnd: false,
      whenClosed: "nobody",
      omitInput: true,
      apply(context, { token }: z.infer<typeof scan>) {
        const scope = sessionScope(context);
        const { state, actor, now, admissions } = context;
        if (!accepts(state.secret, scope, token, now)) {
          throw new AppError("validation_failed", "签到码过期了，请重新扫现场屏幕上的二维码");
        }
        if (currentEntry(context, actor.userId)) return state;
        const entry: Attendance = {
          at: now.toISOString(),
          by: "scan",
          admissionId: requireAdmission(admissions, actor.userId),
        };
        return { ...state, present: { ...state.present, [actor.userId]: entry } };
      },
    },
    mark: {
      input: mark,
      roles: ["organizer"],
      onsite: true,
      whenClosed: "managers",
      async apply(context, { user_id, present }: z.infer<typeof mark>) {
        const { state, now, members, actor, admissions } = context;
        sessionScope(context, actor.role === "organizer");
        if ((await members()).get(user_id) !== "member") {
          throw new AppError("not_found", "这位成员不在活动中");
        }
        if (Boolean(currentEntry(context, user_id)) === present) return state;
        if (!present) {
          const { [user_id]: _removed, ...rest } = state.present;
          return { ...state, present: rest };
        }
        const entry: Attendance = {
          at: now.toISOString(),
          by: "organizer",
          source: manualSource(actor),
          admissionId: requireAdmission(admissions, user_id),
        };
        return { ...state, present: { ...state.present, [user_id]: entry } };
      },
    },
  },
  async report(context) {
    const { members, names } = context;
    const attendees = [...(await members())].filter(([, role]) => role === "member");
    const present = attendees
      .flatMap(([userId]) => {
        const entry = currentEntry(context, userId);
        return entry ? [{ userId, ...entry }] : [];
      })
      .sort((a, b) => a.at.localeCompare(b.at));
    const cards = await names(present.map((item) => item.userId));
    return {
      metrics: [{ label: "已签到", value: `${present.length} / ${attendees.length}` }],
      table: {
        columns: ["姓名", "签到时间", "方式"],
        rows: present.map((item) => [
          cards.get(item.userId) ?? "已注销",
          item.at,
          sourceLabels[sourceOf(item)],
        ]),
      },
    };
  },
  async view(context): Promise<CheckinData> {
    const { actor, members } = context;
    const own = currentEntry(context, actor.userId);
    const mine = { checked_in_at: own?.at ?? null, source: own ? sourceOf(own) : null };
    if (!actor.onsite) return mine;
    // 只算还在场的普通成员：退出或被移出的人不计入
    const attendees = [...(await members())].filter(([, role]) => role === "member");
    const present = attendees.flatMap(([userId]) => {
      const entry = currentEntry(context, userId);
      return entry
        ? [{ user_id: userId, at: entry.at, by: entry.by, source: sourceOf(entry) }]
        : [];
    });
    return { ...mine, present, expected: attendees.length };
  },
  queries: {
    code: {
      roles: ["organizer"],
      onsite: true,
      liveOnly: true,
      run(context): CheckinCode {
        const scope = sessionScope(context);
        const { state, now } = context;
        const elapsed = now.getTime() % CODE_WINDOW_MS;
        return {
          token: sign(state.secret, scope, Math.floor(now.getTime() / CODE_WINDOW_MS)),
          refresh_in: Math.ceil((CODE_WINDOW_MS - elapsed) / 1000),
        };
      },
    },
  },
  provide: {
    async attendees(context) {
      const active = await context.members();
      return Object.keys(context.state.present).filter(
        (id) => active.get(id) === "member" && currentEntry(context, id),
      );
    },
  },
  forget(state, userId) {
    const { [userId]: _removed, ...present } = state.present;
    return { ...state, present };
  },
};
