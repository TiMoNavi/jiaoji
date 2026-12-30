import { activityMine, ActivityScheduleArgs } from "@jiaoji/schema";
import type { AssistantReader } from "../../assistant-data";

const passed = (at: string, now: Date) => Date.parse(at) <= now.getTime();

export default {
  read({ views, tool, input, now, limited, matches }) {
    const boards = views.filter((item) => item.kind === "schedule");
    if (tool === activityMine.name)
      return {
        favorites: boards.flatMap(({ config, data }) =>
          config.items.filter((item) => data.favorites.includes(item.id)).map((item) => item.title),
        ),
      };
    const { when, text } = ActivityScheduleArgs.parse(input);
    const all = boards
      .flatMap(({ config, data }) =>
        config.items.map(
          ({ id, title, starts_at, ends_at, track, location, speaker, description }) => {
            // 未填写结束时间的环节仍按一小时计算。
            const end = ends_at ?? new Date(Date.parse(starts_at) + 3_600_000).toISOString();
            const status = passed(end, now) ? "past" : passed(starts_at, now) ? "now" : "upcoming";
            return {
              title,
              starts_at,
              ends_at,
              track,
              location,
              speaker,
              description,
              status,
              favorite: data.favorites.includes(id),
            };
          },
        ),
      )
      .filter((item) => matches(text, item.title, item.speaker, item.track, item.description))
      .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
    const wanted = {
      all,
      now: all.filter((item) => item.status === "now"),
      next: all.filter((item) => item.status === "upcoming").slice(0, 5),
      favorites: all.filter((item) => item.favorite),
    }[when];
    return { now: now.toISOString(), ...limited(wanted, boards.length > 0, "日程") };
  },
} satisfies AssistantReader;
