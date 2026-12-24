/** 全部功能模块。新模块在这里登记。 */
import type { ActivityKind } from "@jiaoji/schema";
import { board } from "./board";
import { checkin } from "./checkin";
import { contest } from "./contest";
import type { AnyModule } from "./framework";
import { lottery } from "./lottery";
import { schedule } from "./schedule";
import { tasks } from "./tasks";
import { team } from "./team";

export const MODULES: Record<ActivityKind, AnyModule> = {
  schedule,
  checkin,
  team,
  board,
  contest,
  tasks,
  lottery,
};
