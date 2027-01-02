import type { HomeEntry } from "../../entry";

export default {
  describe(item, { data }) {
    if (item.kind !== "team") return null;
    const recruiting =
      item.joined &&
      item.can_find_teammates &&
      (item.remaining ?? 0) > 0 &&
      (!item.closes_at || Date.parse(item.closes_at) > Date.parse(data.event.as_of)) &&
      (item.status === "available" || item.status === "completed");
    const accepts = item.actions.includes("create") || item.actions.includes("apply");
    return {
      priority: recruiting ? 1 : 0,
      detail: item.joined
        ? "我的队伍"
        : item.applied
          ? "已申请"
          : item.status === "available"
            ? "进行中"
            : undefined,
      button: item.joined ? "我的队伍" : accepts ? undefined : "看队伍",
      done: item.joined,
      via: recruiting ? "team" : undefined,
    };
  },
} satisfies HomeEntry;
