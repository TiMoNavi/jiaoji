import type { HomeEntry } from "../../entry";

export default {
  describe(item) {
    if (item.kind !== "tasks") return null;
    const active = item.actions.some((action) =>
      ["complete", "ask_staff", "enter_code"].includes(action),
    );
    const count = item.done !== undefined && item.total !== undefined;
    return {
      detail: count ? `${item.done} / ${item.total}` : undefined,
      button: active ? undefined : "查打卡记录",
      done: count && item.total ? item.done! >= item.total : undefined,
      measureLast: true,
    };
  },
} satisfies HomeEntry;
