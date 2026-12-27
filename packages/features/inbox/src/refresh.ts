import { errorText } from "@jiaoji/api-client";
import type { ContactActions, ContactDecision, InboxData } from "@jiaoji/web-kit/contacts";

export type Actions = Pick<ContactActions, "list"> & {
  decide: (id: string, decision: ContactDecision, signal?: AbortSignal) => Promise<void>;
};
export type Decision = { id: string; decision: ContactDecision };
export type Snapshot = { data?: InboxData; error?: string; notice?: string };

function processed(data: InboxData, { id, decision }: Decision, error?: string): Snapshot {
  const row = data.incoming.find((item) => item.id === id);
  if (!row || row.status !== decision)
    return { data, error: error || "这条介绍的状态有变化，请核对收件箱后再操作" };
  if (decision === "ignored") return { data, notice: "已忽略，对方不会收到通知。" };
  return { data, notice: "已同意介绍，可以在「已连接」里查看对方授权的联系方式。" };
}

/** 写入结果不确定时也读一次当前状态。未重新取得双方授权前不保留旧联系方式。 */
export async function refresh(
  actions: Actions,
  signal: AbortSignal,
  change?: Decision,
): Promise<Snapshot> {
  let failure: string | undefined;
  if (change) {
    try {
      await actions.decide(change.id, change.decision, signal);
    } catch (error) {
      failure = errorText(error);
    }
  }
  signal.throwIfAborted();
  try {
    const data = await actions.list(signal);
    return change ? processed(data, change, failure) : { data };
  } catch (error) {
    return {
      error: (change ? "暂时无法核对处理结果。" : "") + errorText(error) + "，请刷新收件箱。",
    };
  }
}
