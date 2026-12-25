/** 日程：主办方排环节（支持并行会场），成员收藏。 */
import { ScheduleConfig, Uuid, type ScheduleData } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { z } from "zod";
import type { ActivityModule } from "./framework";

interface State {
  favorites: Record<string, string[]>;
}

const favorite = z.object({ item_id: Uuid, on: z.boolean() });

export const schedule: ActivityModule<ScheduleConfig, State> = {
  kind: "schedule",
  version: 1,
  title: "日程",
  provides: ["sessions"],
  needs: {},
  config: ScheduleConfig,
  defaultConfig: () => ({ items: [] }),
  initialState: () => ({ favorites: {} }),
  validate(config) {
    if (new Set(config.items.map((item) => item.id)).size !== config.items.length) {
      throw new AppError("validation_failed", "日程环节重复了");
    }
  },
  actions: {
    favorite: {
      input: favorite,
      roles: ["organizer", "member"],
      afterEnd: true,
      apply({ config, state, actor }, { item_id, on }: z.infer<typeof favorite>) {
        if (!config.items.some((item) => item.id === item_id)) {
          throw new AppError("not_found", "这个环节不在日程里");
        }
        const mine = state.favorites[actor.userId] ?? [];
        if (mine.includes(item_id) === on) return state;
        const next = on ? [...mine, item_id] : mine.filter((id) => id !== item_id);
        return { favorites: { ...state.favorites, [actor.userId]: next } };
      },
    },
  },
  view({ config, state, actor }): ScheduleData {
    const known = new Set(config.items.map((item) => item.id));
    return { favorites: (state.favorites[actor.userId] ?? []).filter((id) => known.has(id)) };
  },
  forget(state, userId) {
    const { [userId]: _removed, ...favorites } = state.favorites;
    return { favorites };
  },
};
