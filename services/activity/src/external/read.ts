import type { RecordData, WindowApproval } from "@jiaoji/schema";
import { answersFor, canAdd } from "../records/actions";
import { activeRows, fieldsFor } from "../records/model";
import { commitScope } from "../records/scope";
import { permission, type WindowBlock, type WindowContext } from "./access";

function project(block: WindowBlock, context: WindowContext, approval: WindowApproval): RecordData {
  const { actor, admissions, activityId, state, config } = context;
  const { collection, external } = block;
  const owner = actor.userId;
  const rows = activeRows(state, admissions);
  const questions = fieldsFor(collection, config);
  const readable =
    external.permissions.includes("records.read") && collection.visibility !== "totals";
  const writable = external.permissions.includes("records.write");
  const mine = rows
    .filter((row) => writable && row.author === owner)
    .map(({ id, values }) => ({
      id,
      mine: true,
      values: readable ? answersFor(questions, values) : {},
    }));
  return {
    window: approval,
    commit_scope: commitScope(activityId, owner, admissions.get(owner)!),
    content: { questions },
    mine,
    can_submit: writable && canAdd(block, config, rows.length, mine.length),
    can_withdraw: writable && !!mine.length,
  };
}

const unavailable = (): RecordData => ({ mine: [], unavailable: true });

export async function windowView(block: WindowBlock, context: WindowContext): Promise<RecordData> {
  try {
    if (!permission(block.kind, context)) return unavailable();
    const current = await context.verifyInstance?.();
    if (!current) return unavailable();
    const verified = { ...context, ...current };
    const approval = permission(block.kind, verified);
    return approval ? project(block, verified, approval) : unavailable();
  } catch {
    // 复核失败或旧记录不符合声明时只停此窗口。错误信息可能带个人内容，不传给其他板块。
    return unavailable();
  }
}
