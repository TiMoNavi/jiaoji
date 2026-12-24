/** 全部功能模块。新模块在这里登记。 */
import type { ActivityKind } from "@jiaoji/schema";
import { checkin } from "./checkin";
import type { AnyModule } from "./framework";
import { schedule } from "./schedule";

export const MODULES: Record<ActivityKind, AnyModule> = { schedule, checkin };
