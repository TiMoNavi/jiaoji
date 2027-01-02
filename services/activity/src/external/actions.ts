import type { RecordConfig } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { ModuleAction } from "../framework";
import { actionsFor } from "../records/actions";
import { permission, type WindowBlock, type WindowContext, type WindowState } from "./access";

type Action = ModuleAction<RecordConfig, WindowState>;

function checked(block: WindowBlock, action: Action): Action {
  function check(context: WindowContext, input: never, replaying: boolean) {
    const approval = permission(block.kind, context);
    if (!approval || !block.external.permissions.includes("records.write"))
      throw new AppError("forbidden", "此窗口暂时无法使用，请返回活动或联系主办方");
    action.checkAvailability!(context, input, replaying);
    return approval;
  }
  return {
    ...action,
    checkAvailability: check,
    async apply(context, input) {
      const approval = check(context, input, false);
      const next = await action.apply(context, input);
      if (next === context.state) return next;
      return { ...next, origin: { ...approval, activityId: context.activityId } };
    },
  };
}

/** 只允许站内原有的两种动作。身份、版本、入场、撤回目标和幂等回执沿用记录引擎。 */
export function windowActions(block: WindowBlock): Record<string, Action> {
  if (!block.external.permissions.includes("records.write")) return {};
  const actions = actionsFor(block);
  return {
    submit: checked(block, actions.submit!),
    withdraw: checked(block, actions.withdraw!),
  };
}
