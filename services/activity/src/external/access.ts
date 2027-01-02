import {
  blockDefinition,
  type ExternalKind,
  type RecordConfig,
  type WindowApproval,
  type WindowDescription,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { ActivityEdit, ModuleContext } from "../framework";
import { isUpcoming } from "../opening";
import { accepting } from "../records/actions";
import type { Description, State } from "../records/model";
import { windowApproved } from "./policy";

export type WindowBlock = Description & { kind: ExternalKind; external: WindowDescription };
export type WindowState = State & { origin?: WindowApproval & { activityId: string } };
export type WindowContext = ModuleContext<RecordConfig, WindowState>;

export function definition(kind: ExternalKind): WindowBlock {
  const block = blockDefinition(kind);
  const { external, collection } = block;
  if (block.engine !== "external" || !external || !collection || !Array.isArray(collection.fields))
    throw new Error("缺少窗口说明或固定字段");
  return { ...block, kind, external, collection };
}

// 主办方撤销同意书后仍保留最初的数据归属，防止授权给新版程序时带出旧记录。
function matchesOrigin(state: WindowState, activityId: string, approval: WindowApproval) {
  if (!state.sealed && !state.rows.length && !state.origin) return true;
  return (
    state.origin?.activityId === activityId &&
    state.origin.version === approval.version &&
    state.origin.digest === approval.digest
  );
}

export function checkEdit(kind: ExternalKind, edit: ActivityEdit<RecordConfig, WindowState>) {
  const { state, activityId, kindVersion, after, before } = edit;
  const approval = after.config.window_approval;
  const previous = before.config.window_approval;
  if (
    !after.open &&
    (!approval || (approval.version === previous?.version && approval.digest === previous.digest))
  )
    return { state };
  if (!activityId || !approval || !windowApproved(kind, after.config, kindVersion))
    throw new AppError("forbidden", "请先确认平台已允许此版本，并在本场同意窗口所需的权限");
  if (!matchesOrigin(state, activityId, approval))
    throw new AppError("conflict", "这里已有旧版窗口的记录，请添加新板块");
  return { state };
}

export function permission(kind: ExternalKind, context: WindowContext) {
  const { actor, admissions, config, activityId, kindVersion, state, now } = context;
  const approval = config.window_approval;
  if (
    !activityId ||
    !context.open ||
    !Number.isSafeInteger(context.version) ||
    !Number.isFinite(now.getTime()) ||
    actor.purpose ||
    !admissions.get(actor.userId) ||
    !approval ||
    !windowApproved(kind, config, kindVersion) ||
    !matchesOrigin(state, activityId, approval) ||
    isUpcoming(config, now) ||
    !accepting(context)
  )
    return;
  return approval;
}
