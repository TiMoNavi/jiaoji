import type { HomeEntry } from "../../entry";

export default {
  describe(item, { data, session }) {
    return {
      detail: data.event.ended ? "看回顾" : undefined,
      priority: item.activity_id === session?.activity_id ? 1 : 0,
    };
  },
} satisfies HomeEntry;
