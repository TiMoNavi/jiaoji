/**
 * 抽奖：从本场成员里抽，可以限定已签到或完成了若干打卡任务的人。开奖只能由主办方点击。
 * 一个人最多中一次；作废（例如人不在场）的名额可以重抽，作废过的人不再抽中。
 */
import { blockDefinition, LotteryConfig, Uuid, type LotteryData } from "@jiaoji/schema";
import { projectPrizes } from "./assistant";
import { progressOf, copyLottery, lotteryIssues } from "./details";
import { AppError } from "@jiaoji/server";
import { randomInt } from "node:crypto";
import { z } from "zod";
import type { ActivityModule, ModuleContext } from "../../framework";
import { rejectContacts } from "../../text";
import { assertOpened, isUpcoming } from "../../opening";

interface Winner {
  prize_id: string;
  user_id: string;
  admissionId?: string;
}

interface State {
  /** 按抽出的先后 */
  winners: Winner[];
  excluded: string[];
}

type Context = ModuleContext<LotteryConfig, State>;

function requirements({ config, upstream, admissions }: Context) {
  const checked = upstream.attendees && new Set(upstream.attendees);
  const completed =
    upstream.completions && new Map(upstream.completions.map((row) => [row.user_id, row.done]));
  return { checked, completed, admissions, minimum: config.min_tasks };
}

type Requirements = ReturnType<typeof requirements>;

function missing({ checked, completed, admissions, minimum }: Requirements, userId: string) {
  if (!admissions.has(userId)) return ["暂时无法核对你的入场记录，请刷新后再试"];
  const reasons: string[] = [];
  if (checked && !checked.has(userId)) reasons.push("请先完成签到");
  if (completed) {
    const count = minimum - (completed.get(userId) ?? 0);
    if (count > 0) reasons.push(`还需完成 ${count} 项打卡`);
  }
  return reasons;
}

function emptyPool(
  { checked, completed, admissions, minimum }: Requirements,
  participants: string[],
  qualified: number,
) {
  if (!participants.length) return "当前没有参加者，请等待成员入场";
  if (!participants.some((id) => admissions.has(id)))
    return "暂时无法核对参加者的入场记录，请刷新后再试";
  if (qualified) return "达到条件的人都已中奖或奖项已作废，请等待其他成员达标";
  const needed = [checked && "签到", completed && `${minimum} 项打卡`].filter(Boolean).join("和");
  return `暂时无人完成${needed}，请等待参加者达标`;
}

async function candidates(context: Context) {
  const { state } = context;
  const roles = await context.members();
  const people = [...roles].filter(([, role]) => role === "member").map(([id]) => id);
  const required = requirements(context);
  const qualified = people.filter((id) => !missing(required, id).length);
  const taken = new Set([...state.winners.map((winner) => winner.user_id), ...state.excluded]);
  const pool = qualified.filter((id) => !taken.has(id));
  const emptyReason = pool.length ? undefined : emptyPool(required, people, qualified.length);
  return { roles, required, pool, emptyReason };
}

function remainingSlots(state: State, prize: LotteryConfig["prizes"][number]) {
  return prize.count - state.winners.filter((winner) => winner.prize_id === prize.id).length;
}

function reasonsFor(
  context: Context,
  selection: Awaited<ReturnType<typeof candidates>>,
  vacant: boolean,
) {
  const { state, config, actor, open } = context;
  if (!open) return ["抽奖已关闭"];
  if (!selection.roles.has(actor.userId)) return ["入场记录已变更，请刷新后再试"];
  if (selection.roles.get(actor.userId) !== "member") return ["活动创建者不参加抽奖"];
  if (state.winners.some((winner) => winner.user_id === actor.userId))
    return ["你已经中奖，每人只能中一次"];
  if (state.excluded.includes(actor.userId)) return ["你的奖项已作废，不能再次参加"];
  if (isUpcoming(config, context.now)) return ["抽奖尚未开放，请到开放时间再试"];
  if (!config.prizes.length) return ["主办方还没有设置奖项"];
  if (!vacant) return ["本次奖项已经抽完"];
  return missing(selection.required, actor.userId);
}

async function visibleWinners(
  { actor, state, admissions, names }: Context,
  roles: ReadonlyMap<string, string>,
) {
  // 离场者的名额仍被占用，管理者手动作废才可补抽。公开名单不再展示其身份。
  const assistant = actor.purpose === "assistant";
  const active = state.winners.filter(
    ({ user_id, admissionId }) =>
      roles.get(user_id) === "member" &&
      (admissionId ? admissionId === admissions.get(user_id) : !assistant),
  );
  const current = new Set(active.map((winner) => winner.user_id));
  const cards = await names([...current]);
  const visible = !assistant && actor.role === "organizer" ? state.winners : active;
  return visible.map(({ user_id, prize_id }) => ({
    user_id,
    prize_id,
    name: current.has(user_id) ? (cards.get(user_id) ?? "已注销") : "已离场",
  }));
}

const draw = z.object({ prize_id: Uuid });
const voidWin = z.object({ user_id: Uuid });

const details = blockDefinition("lottery");
const lottery: ActivityModule<LotteryConfig, State> = {
  kind: "lottery",
  version: details.version,
  title: details.title,
  provides: [...details.provides],
  needs: { ...details.needs },
  config: LotteryConfig,
  progress: progressOf,
  assistantData: projectPrizes,
  copySettings: copyLottery,
  setupIssues: lotteryIssues,
  defaultConfig: () => ({ prizes: [], min_tasks: 1 }),
  initialState: () => ({ winners: [], excluded: [] }),
  validate(config) {
    if (new Set(config.prizes.map((prize) => prize.id)).size !== config.prizes.length) {
      throw new AppError("validation_failed", "奖项不能重复");
    }
    rejectContacts(...config.prizes.map((prize) => prize.name));
  },
  async report(context) {
    const winners = await visibleWinners(context, await context.members());
    const prizes = new Map(context.config.prizes.map((prize) => [prize.id, prize.name]));
    return {
      metrics: [{ label: "已抽出", value: String(winners.length) }],
      table: {
        columns: [...details.columns],
        rows: winners.map((winner) => [prizes.get(winner.prize_id) ?? "", winner.name]),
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
      afterEnd: false,
      whenClosed: "nobody",
      roles: ["organizer"],
      checkAvailability: (context) => assertOpened(context, "抽奖"),
      async apply(context: Context, { prize_id }: z.infer<typeof draw>) {
        const { state, config, admissions } = context;
        const prize = config.prizes.find((item) => item.id === prize_id);
        if (!prize) throw new AppError("not_found", "没有这个奖项");
        const open = remainingSlots(state, prize);
        if (open <= 0) return state;
        const { pool, emptyReason } = await candidates(context);
        if (emptyReason) throw new AppError("conflict", emptyReason);
        const drawn = Array.from(
          { length: Math.min(open, pool.length) },
          () => pool.splice(randomInt(pool.length), 1)[0]!,
        );
        const winners = [
          ...state.winners,
          ...drawn.map((user_id) => ({ prize_id, user_id, admissionId: admissions.get(user_id) })),
        ];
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
    const { state, config, actor } = context;
    const selection = await candidates(context);
    const vacant =
      context.open &&
      !isUpcoming(config, context.now) &&
      config.prizes.some((prize) => remainingSlots(state, prize) > 0);
    const reasons = reasonsFor(context, selection, vacant);
    return {
      winners: await visibleWinners(context, selection.roles),
      eligible: reasons.length === 0,
      eligibility_reasons: reasons,
      ...(vacant && selection.emptyReason ? { empty_reason: selection.emptyReason } : {}),
      ...(actor.role === "organizer" ? { remaining: vacant ? selection.pool.length : 0 } : {}),
    };
  },
  forget: (state, userId) => ({
    winners: state.winners.filter((winner) => winner.user_id !== userId),
    excluded: state.excluded.filter((id) => id !== userId),
  }),
};

export default lottery;
