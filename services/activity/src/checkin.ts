/**
 * 签到：主办方的屏幕显示定时更换的二维码，成员用手机扫；主办方也能人工补签和撤销。
 * 签到码是按时间窗算的 HMAC，转发出去很快就失效。
 */
import { CheckinConfig, Uuid, type CheckinCode, type CheckinData } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { ActivityModule } from "./framework";

export const CODE_WINDOW_MS = 30_000;
/** 接受最近几个时间窗：给扫码后打开页面、登录留时间 */
const ACCEPTED_WINDOWS = 4;

interface State {
  secret: string;
  present: Record<string, { at: string; by: "scan" | "organizer" }>;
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

const scan = z.object({ token: z.string().max(64) });
const mark = z.object({ user_id: Uuid, present: z.boolean() });

export const checkin: ActivityModule<CheckinConfig, State> = {
  kind: "checkin",
  version: 1,
  title: "签到",
  provides: ["attendees"],
  needs: { sessions: "sessions" },
  config: CheckinConfig,
  defaultConfig: () => ({ item_id: null }),
  initialState: () => ({ secret: randomBytes(32).toString("base64url"), present: {} }),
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
      roles: ["organizer", "member"],
      apply({ activityId, state, actor, now }, { token }: z.infer<typeof scan>) {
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
      async apply({ state, now, members }, { user_id, present }: z.infer<typeof mark>) {
        if (Boolean(state.present[user_id]) === present) return state;
        if (!present) {
          const { [user_id]: _removed, ...rest } = state.present;
          return { ...state, present: rest };
        }
        if (!(await members()).has(user_id)) {
          throw new AppError("not_found", "这位成员不在活动中");
        }
        const entry = { at: now.toISOString(), by: "organizer" as const };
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
          item.by === "scan" ? "扫码" : "补签",
        ]),
      },
    };
  },
  async view({ state, actor, members }): Promise<CheckinData> {
    const mine = { checked_in_at: state.present[actor.userId]?.at ?? null };
    if (!actor.onsite) return mine;
    // 只算还在场的普通成员：退出或被移出的人不计入
    const attendees = [...(await members())].filter(([, role]) => role === "member");
    const present = attendees.flatMap(([userId]) => {
      const entry = state.present[userId];
      return entry ? [{ user_id: userId, ...entry }] : [];
    });
    return { ...mine, present, expected: attendees.length };
  },
  queries: {
    code: {
      roles: ["organizer"],
      onsite: true,
      run({ activityId, state, now }): CheckinCode {
        const elapsed = now.getTime() % CODE_WINDOW_MS;
        return {
          token: sign(state.secret, activityId, Math.floor(now.getTime() / CODE_WINDOW_MS)),
          refresh_in: Math.ceil((CODE_WINDOW_MS - elapsed) / 1000),
        };
      },
    },
  },
  provide: {
    async attendees({ state }) {
      return Object.keys(state.present);
    },
  },
  forget(state, userId) {
    const { [userId]: _removed, ...present } = state.present;
    return { ...state, present };
  },
};
