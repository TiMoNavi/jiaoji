import { blockDefinition, type AutomationKind } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { z } from "zod";
import type { ActivityModule } from "../framework";

type Empty = Record<string, never>;

// 笔记和草稿都不经过板块设置、动作、状态或报表。板块只提供主办方开关。
export default function makeAutomation(kind: AutomationKind): ActivityModule<Empty, Empty> {
  const block = blockDefinition(kind);
  if (block.engine !== "automation" || !block.automation) throw new Error("缺少起草权限说明");
  return {
    kind,
    title: block.title,
    version: block.version,
    needs: {},
    provides: [],
    config: z.strictObject({}),
    defaultConfig: () => ({}),
    initialState: () => ({}),
    actions: {},
    onEdit({ kindVersion, after, state }) {
      if (after.open && kindVersion !== block.version)
        throw new AppError("conflict", "起草规则已更新，请重新添加这个板块");
      return { state };
    },
    view({ actor }) {
      if (actor.role !== "organizer" || actor.purpose)
        throw new AppError("forbidden", "请从主办方后台查看");
      return {};
    },
    forget: () => ({}),
  };
}
