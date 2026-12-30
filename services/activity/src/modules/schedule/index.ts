/** 日程：主办方排环节（支持并行会场），成员收藏。 */
import { blockDefinition, ScheduleConfig, Uuid, type ScheduleData } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { z } from "zod";
import { sessionCards } from "../../cards/modules/schedule";
import type { ActivityModule } from "../../framework";
import { reviseSchedule, type ScheduleState } from "./changes";
import { handoutData, handouts, handoutSlot } from "./handouts";

function conflictingItems(config: ScheduleConfig, favorites: string[]) {
  const selected = new Set(favorites);
  const intervals = config.items
    .filter((item) => selected.has(item.id))
    .map((item) => {
      const start = Date.parse(item.starts_at);
      // 与 activity.schedule 查询一致，未填结束时按一小时提示冲突。
      const end = item.ends_at ? Date.parse(item.ends_at) : start + 3_600_000;
      return { id: item.id, start, end };
    });
  return intervals
    .filter((item) =>
      intervals.some(
        (other) => item.id !== other.id && item.start < other.end && other.start < item.end,
      ),
    )
    .map((item) => item.id);
}

const favorite = z.object({ item_id: Uuid, on: z.boolean() });

const details = blockDefinition("schedule");
const schedule: ActivityModule<ScheduleConfig, ScheduleState> = {
  kind: "schedule",
  cards: sessionCards,
  version: details.version,
  title: details.title,
  provides: [...details.provides],
  needs: { ...details.needs },
  config: ScheduleConfig,
  defaultConfig: () => ({ items: [] }),
  initialState: () => ({ favorites: {} }),
  onEdit: reviseSchedule,
  setupIssues({ row }) {
    return ScheduleConfig.parse(row.config).items.length
      ? []
      : [{ field: "items", action: "请添加至少一个日程环节" }];
  },
  attachmentPolicy: {
    closeForManagers: true,
    recheck: true,
    label: "讲者资料",
    missing: "该环节未开放资料或授权已撤下，请刷新日程",
    ended: "活动已结束，不能再上传讲者资料",
    forbidden: "只有主办方能上传讲者资料",
    removeForbidden: "只有主办方能撤下讲者资料",
  },
  attachments: handoutSlot,
  validate(config) {
    if (new Set(config.items.map((item) => item.id.toLowerCase())).size !== config.items.length) {
      throw new AppError("validation_failed", "日程环节重复了");
    }
  },
  provide: {
    async sessions({ config, state, open }) {
      const versions = new Map<string, number>();
      for (const { id } of config.items) {
        versions.set(id, Math.max(state.reopenedAtVersion ?? 0, state.revisions?.[id] ?? 0));
      }
      return { open, versions };
    },
  },
  actions: {
    handouts,
    favorite: {
      input: favorite,
      roles: ["organizer", "member"],
      afterEnd: true,
      whenClosed: "nobody",
      apply({ config, state, actor }, { item_id, on }: z.infer<typeof favorite>) {
        if (!config.items.some((item) => item.id === item_id)) {
          throw new AppError("not_found", "这个环节不在日程里");
        }
        const mine = state.favorites[actor.userId] ?? [];
        if (mine.includes(item_id) === on) return state;
        const next = on ? [...mine, item_id] : mine.filter((id) => id !== item_id);
        return { ...state, favorites: { ...state.favorites, [actor.userId]: next } };
      },
    },
  },
  view(context): ScheduleData {
    const { config, state, actor } = context;
    const known = new Set(config.items.map((item) => item.id));
    const favorites = (state.favorites[actor.userId] ?? []).filter((id) => known.has(id));
    return { favorites, conflicts: conflictingItems(config, favorites), ...handoutData(context) };
  },
  forget(state, userId) {
    const { [userId]: _removed, ...favorites } = state.favorites;
    return { ...state, favorites };
  },
};

export default schedule;
