import { randomUUID } from "node:crypto";
import { ScheduleHandouts, type ScheduleConfig, type ScheduleData } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { ActivityModule, ModuleAction, ModuleContext } from "./framework";
import type { ScheduleState } from "./schedule-changes";

type Context = ModuleContext<ScheduleConfig, ScheduleState>;

export const handouts: ModuleAction<ScheduleConfig, ScheduleState> = {
  roles: ["organizer"],
  input: ScheduleHandouts,
  whenClosed: "nobody",
  afterEnd: false,
  // 仍须已发布。会后或日程关闭时，主办方只能收回授权。
  mayModerate(_context, { on }: ScheduleHandouts) {
    return !on;
  },
  apply({ state, config }, { item_id, on }: ScheduleHandouts) {
    const item = config.items.find(
      (candidate) => candidate.id.toLowerCase() === item_id.toLowerCase(),
    );
    if (!item) throw new AppError("not_found", "这个环节已移除，请刷新日程");
    const current = state.handouts ?? {};
    if (Boolean(current[item.id]) === on) return state;
    if (on) return { ...state, handouts: { ...current, [item.id]: randomUUID() } };
    const { [item.id]: _discarded, ...remaining } = current;
    const { handouts: _prior, ...rest } = state;
    return Object.keys(remaining).length ? { ...rest, handouts: remaining } : rest;
  },
};

export function handoutData({ actor, state, open }: Context): Pick<ScheduleData, "handouts"> {
  if (!open && actor.role !== "organizer") return {};
  return state.handouts ? { handouts: state.handouts } : {};
}

export const handoutSlot: NonNullable<
  ActivityModule<ScheduleConfig, ScheduleState>["attachments"]
> = ({ state, config, actor, open }, slot) => {
  // 整块开关仅影响可见性。每次下载都要匹配当前报告的这一次授权。
  if (!open || !config.items.some((item) => state.handouts?.[item.id] === slot)) return null;
  const manages = actor.role === "organizer";
  return { writable: manages, mayModerate: manages, team_name: null, deadline: null };
};
