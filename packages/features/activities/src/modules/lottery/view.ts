import type { Display } from "../../module-view";
import type { Lottery } from "../../activity-types";

export default {
  brief: (item) =>
    item.data.winners.length + (item.data.remaining === undefined ? " 人中奖" : " 条中奖记录"),
} satisfies Display<Lottery>;
