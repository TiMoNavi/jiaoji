/**
 * 签到：主办方的屏幕显示定时更换的二维码，成员用手机扫；主办方也能人工补签和撤销。
 * 签到码是按时间窗算的 HMAC，转发出去很快就失效。
 */
import {
  blockDefinition,
  CheckinConfig,
  Uuid,
  type CheckinCode,
  type CheckinData,
  type CheckinSource,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { currentAttendees, signInReport } from "../../attendance/ledger";
import { copyCheckin, checkinIssues, checkinFields, attendance } from "./details";
import { checkinReferences } from "../../attendance/reference";
import { assertOpened, isUpcoming, openingChanged } from "../../opening";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { ActivityModule, ModuleContext } from "../../framework";

export const CODE_WINDOW_MS = 30_000;
/** 接受最近几个时间窗：给扫码后打开页面、登录留时间 */
const ACCEPTED_WINDOWS = 4;

interface Attendance {
  at: string;
  by: "scan" | "organizer";
  source?: CheckinSource;
  /** 旧记录没有入场标识，保留原来的成员核验。新记录只认本次入场。 */
  admissionId?: string;
  /** 重新扫码或人工确认时保留原来的历史时间，不将它当成本轮依据。 */
  previous?: Pick<Attendance, "at" | "by" | "source">;
}

interface State {
  secret: string;
  present: Record<string, Attendance>;
}

export type CheckinState = State;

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

function confirmAttendance(context: CheckinContext, id: string, by: Attendance["by"]): State {
  const { state, admissions, actor, now } = context;
  const current = currentEntry(context, id);
  const admissionId = admissions.get(id);
  if (current && (current.admissionId || !admissionId)) return state;
  if (!admissionId) throw new AppError("conflict", "暂时无法确认本次入场，请刷新后重试");
  const original = state.present[id];
  const previous = original?.admissionId ? original.previous : original;
  const entry: Attendance = {
    at: now.toISOString(),
    by,
    admissionId,
    ...(by === "organizer" ? { source: manualSource(actor) } : {}),
    ...(previous ? { previous } : {}),
  };
  return { ...state, present: { ...state.present, [id]: entry } };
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
const mark = z.object({
  user_id: Uuid.toLowerCase(),
  present: z.boolean(),
  checkin_ref: z.string().min(1).max(24).optional(),
});

const details = blockDefinition("checkin");
const checkin: ActivityModule<CheckinConfig, State> = {
  kind: "checkin",
  version: details.version,
  title: details.title,
  provides: [...details.provides],
  needs: { ...details.needs },
  config: CheckinConfig,
  wiringIssue: { field: "item_id", action: "请重新选择日程中的环节" },
  setupIssues: checkinIssues,
  copySettings: copyCheckin,
  displayFields: checkinFields,
  attendance,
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
      openingChanged(before.config.opens_at, after.config.opens_at) ||
      before.open !== after.open ||
      before.links.sessions !== after.links.sessions ||
      before.config.item_id !== after.config.item_id;
    // 改期、重开或换场后旧屏幕上的码立即作废，历史到场记录保留。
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
      checkAvailability: (context) => assertOpened(context, "签到"),
      apply(context, { token }: z.infer<typeof scan>) {
        const scope = sessionScope(context);
        const { state, actor, now } = context;
        if (!accepts(state.secret, scope, token, now)) {
          throw new AppError("validation_failed", "签到码过期了，请重新扫现场屏幕上的二维码");
        }
        return confirmAttendance(context, actor.userId, "scan");
      },
    },
    mark: {
      input: mark,
      roles: ["organizer"],
      onsite: true,
      whenClosed: "managers",
      checkAvailability(
        context,
        { present, user_id, checkin_ref }: z.infer<typeof mark>,
        replaying,
      ) {
        const correction = !present && (replaying || currentEntry(context, user_id));
        if (!correction) assertOpened(context, "签到");
        if (checkin_ref && checkinReferences(context.admissions).get(user_id) !== checkin_ref)
          throw new AppError("conflict", "这次入场的核对号已变化，请刷新名单后与本人重新核对");
      },
      async apply(context, { user_id, present }: z.infer<typeof mark>) {
        const { state, members, actor } = context;
        sessionScope(context, actor.role === "organizer");
        if ((await members()).get(user_id) !== "member") {
          throw new AppError("not_found", "这位成员不在活动中");
        }
        if (present) return confirmAttendance(context, user_id, "organizer");
        if (!currentEntry(context, user_id)) return state;
        const { [user_id]: _removed, ...rest } = state.present;
        return { ...state, present: rest };
      },
    },
  },
  report(context) {
    return signInReport(context, details.columns, (userId) => {
      const record = context.state.present[userId];
      return record ? { ...record, method: sourceLabels[sourceOf(record)] } : undefined;
    });
  },
  async view(context): Promise<CheckinData> {
    const { actor, members } = context;
    const own = currentEntry(context, actor.userId);
    const corrections =
      actor.role === "organizer" && actor.onsite && isUpcoming(context.config, context.now);
    const references =
      actor.participant || corrections ? checkinReferences(context.admissions) : undefined;
    const reference = actor.participant && references?.get(actor.userId);
    const mine = {
      checked_in_at: own?.at ?? null,
      source: own ? sourceOf(own) : null,
      ...(reference && { checkin_ref: reference }),
      ...(own && !own.admissionId && { historical: true }),
    };
    if (!actor.onsite) return mine;
    // 只算还在场的普通成员：退出或被移出的人不计入
    const attendees = [...(await members())].filter(([, role]) => role === "member");
    const present = attendees.flatMap(([userId]) => {
      const entry = currentEntry(context, userId);
      return entry
        ? [
            {
              user_id: userId,
              at: entry.at,
              by: entry.by,
              source: sourceOf(entry),
              ...(corrections && entry.admissionId && { checkin_ref: references?.get(userId) }),
              ...(!entry.admissionId && { historical: true }),
            },
          ]
        : [];
    });
    return { ...mine, present, expected: attendees.length };
  },
  queries: {
    people: {
      targetsOf: "mark",
      includeSelf: true,
      references: checkinReferences,
      checkAvailability(context) {
        assertOpened(context, "签到");
        sessionScope(context, context.actor.role === "organizer");
      },
    },
    code: {
      roles: ["organizer"],
      onsite: true,
      liveOnly: true,
      run(context): CheckinCode {
        assertOpened(context, "签到");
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
      if (isUpcoming(context.config, context.now)) return [];
      return currentAttendees(context.state.present, {
        roles: await context.members(),
        admissions: context.admissions,
      });
    },
  },
  forget(state, userId) {
    const { [userId]: _removed, ...present } = state.present;
    return { ...state, present };
  },
};

export default checkin;
