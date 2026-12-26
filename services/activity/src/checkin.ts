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

function sourceOf(entry: Attendance): CheckinSource {
  return entry.source ?? (entry.by === "scan" ? "scan" : "manual");
}

function manualSource(actor: ModuleContext<CheckinConfig, State>["actor"]): CheckinSource {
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

function requireSession({ config, upstream }: ModuleContext<CheckinConfig, State>) {
  if (!config.item_id && !upstream.sessions) return;
  if (!config.item_id || !upstream.sessions?.includes(config.item_id)) {
    throw new AppError("conflict", "这个场次还不能签到，请联系主办方核对日程和环节");
  }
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
        requireSession(context);
        const { activityId, state, actor, now } = context;
        if (!accepts(state.secret, activityId, token, now)) {
          throw new AppError("validation_failed", "签到码过期了，请重新扫现场屏幕上的二维码");
        }
        if (state.present[actor.userId]) return state;
        const entry = { at: now.toISOString(), by: "scan" as const };
        return { ...state, present: { ...state.present, [actor.userId]: entry } };
      },
    },
    mark: {
      input: mark,
      roles: ["organizer"],
      onsite: true,
      whenClosed: "managers",
      async apply(context, { user_id, present }: z.infer<typeof mark>) {
        requireSession(context);
        const { state, now, members, actor } = context;
        if ((await members()).get(user_id) !== "member") {
          throw new AppError("not_found", "这位成员不在活动中");
        }
        if (Boolean(state.present[user_id]) === present) return state;
        if (!present) {
          const { [user_id]: _removed, ...rest } = state.present;
          return { ...state, present: rest };
        }
        const entry: Attendance = {
          at: now.toISOString(),
          by: "organizer",
          source: manualSource(actor),
        };
        return { ...state, present: { ...state.present, [user_id]: entry } };
      },
    },
  },
  async report({ state, members, names }) {
    const attendees = [...(await members())].filter(([, role]) => role === "member");
    const present = attendees
      .flatMap(([userId]) => {
        const entry = state.present[userId];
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
  async view({ state, actor, members }): Promise<CheckinData> {
    const own = state.present[actor.userId];
    const mine = { checked_in_at: own?.at ?? null, source: own ? sourceOf(own) : null };
    if (!actor.onsite) return mine;
    // 只算还在场的普通成员：退出或被移出的人不计入
    const attendees = [...(await members())].filter(([, role]) => role === "member");
    const present = attendees.flatMap(([userId]) => {
      const entry = state.present[userId];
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
        requireSession(context);
        const { activityId, state, now } = context;
        const elapsed = now.getTime() % CODE_WINDOW_MS;
        return {
          token: sign(state.secret, activityId, Math.floor(now.getTime() / CODE_WINDOW_MS)),
          refresh_in: Math.ceil((CODE_WINDOW_MS - elapsed) / 1000),
        };
      },
    },
  },
  provide: {
    async attendees({ state, members }) {
      const active = await members();
      return Object.keys(state.present).filter((id) => active.get(id) === "member");
    },
  },
  forget(state, userId) {
    const { [userId]: _removed, ...present } = state.present;
    return { ...state, present };
  },
};
