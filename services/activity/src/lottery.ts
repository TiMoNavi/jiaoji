/**
 * 抽奖：从本场成员里抽，可以限定已签到或完成了若干打卡任务的人。开奖只能由主办方点击。
 * 一个人最多中一次；作废（例如人不在场）的名额可以重抽，作废过的人不再抽中。
 */
import { LotteryConfig, Uuid, type LotteryData } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { randomInt } from "node:crypto";
import { z } from "zod";
import type { ActivityModule, ModuleContext } from "./framework";
import { rejectContacts } from "./text";

interface State {
  /** 按抽出的先后 */
  winners: { prize_id: string; user_id: string }[];
  excluded: string[];
}

type Context = ModuleContext<LotteryConfig, State>;

/** 主办方不参加抽奖 */
async function eligible({ config, members, upstream }: Context) {
  const present = upstream.attendees && new Set(upstream.attendees);
  const finished =
    upstream.completions &&
    new Set(
      upstream.completions
        .filter((item) => item.done >= config.min_tasks)
        .map((item) => item.user_id),
    );
  return [...(await members())]
    .filter(([, role]) => role === "member")
    .map(([userId]) => userId)
    .filter((id) => (!present || present.has(id)) && (!finished || finished.has(id)));
}

async function remaining(context: Context) {
  const { state } = context;
  const taken = new Set([...state.winners.map((w) => w.user_id), ...state.excluded]);
  return (await eligible(context)).filter((id) => !taken.has(id));
}

const draw = z.object({ prize_id: Uuid });
const voidWin = z.object({ user_id: Uuid });

export const lottery: ActivityModule<LotteryConfig, State> = {
  kind: "lottery",
  version: 1,
  title: "抽奖",
  provides: [],
  needs: { attendees: "attendees", completions: "completions" },
  config: LotteryConfig,
  defaultConfig: () => ({ prizes: [], min_tasks: 1 }),
  initialState: () => ({ winners: [], excluded: [] }),
  validate(config) {
    if (new Set(config.prizes.map((prize) => prize.id)).size !== config.prizes.length) {
      throw new AppError("validation_failed", "奖项不能重复");
    }
    rejectContacts(...config.prizes.map((prize) => prize.name));
  },
  async report({ state, config, names }) {
    const cards = await names(state.winners.map((winner) => winner.user_id));
    const prizes = new Map(config.prizes.map((prize) => [prize.id, prize.name]));
    return {
      metrics: [{ label: "已抽出", value: String(state.winners.length) }],
      table: {
        columns: ["奖项", "姓名"],
        rows: state.winners.map((winner) => [
          prizes.get(winner.prize_id) ?? "",
          cards.get(winner.user_id) ?? "已注销",
        ]),
      },
    };
  },
  checkChange(state, _before, after) {
    for (const id of new Set(state.winners.map((winner) => winner.prize_id))) {
      const drawn = state.winners.filter((winner) => winner.prize_id === id).length;
      if ((after.prizes.find((prize) => prize.id === id)?.count ?? 0) < drawn) {
        throw new AppError("conflict", "这个奖已经抽出了人，不能删掉或把名额改得更少");
      }
    }
  },
  linksLocked: (state) => state.winners.length > 0,
  actions: {
    draw: {
      input: draw,
      roles: ["organizer"],
      async apply(context: Context, { prize_id }: z.infer<typeof draw>) {
        const { state, config } = context;
        const prize = config.prizes.find((item) => item.id === prize_id);
        if (!prize) throw new AppError("not_found", "没有这个奖项");
        const open = prize.count - state.winners.filter((w) => w.prize_id === prize_id).length;
        if (open <= 0) return state;
        const pool = await remaining(context);
        if (!pool.length) throw new AppError("conflict", "现在没有可以抽中的人了");
        const drawn = Array.from(
          { length: Math.min(open, pool.length) },
          () => pool.splice(randomInt(pool.length), 1)[0]!,
        );
        const winners = [...state.winners, ...drawn.map((user_id) => ({ prize_id, user_id }))];
        return { ...state, winners };
      },
    },
    void: {
      input: voidWin,
      roles: ["organizer"],
      apply({ state }: Context, { user_id }: z.infer<typeof voidWin>) {
        if (!state.winners.some((winner) => winner.user_id === user_id)) return state;
        return {
          winners: state.winners.filter((winner) => winner.user_id !== user_id),
          excluded: [...state.excluded, user_id],
        };
      },
    },
  },
  async view(context): Promise<LotteryData> {
    const { state, actor, names } = context;
    const cards = await names(state.winners.map((winner) => winner.user_id));
    return {
      winners: state.winners.map((winner) => ({
        ...winner,
        name: cards.get(winner.user_id) ?? "已注销",
      })),
      eligible: (await eligible(context)).includes(actor.userId),
      ...(actor.role === "organizer" ? { remaining: (await remaining(context)).length } : {}),
    };
  },
  forget: (state, userId) => ({
    winners: state.winners.filter((winner) => winner.user_id !== userId),
    excluded: state.excluded.filter((id) => id !== userId),
  }),
};
