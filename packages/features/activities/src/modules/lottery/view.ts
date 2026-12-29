import type { Display } from "../../module-view";
import type { Lottery } from "../../activity-types";

export default { brief: (item) => item.data.winners.length + " 人中奖" } satisfies Display<Lottery>;
