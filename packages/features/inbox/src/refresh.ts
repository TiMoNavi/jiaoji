import { changeIntroductionRequest, errorText, type IntroductionChange } from "@jiaoji/api-client";
import type { Approval } from "./approval";
import type { ContactActions, ContactDecision, InboxData } from "@jiaoji/web-kit/contacts";

export type Actions = Pick<ContactActions, "list"> & {
  decide: (id: string, decision: ContactDecision, signal?: AbortSignal) => Promise<void>;
};
export type Decision = { id: string; original?: string | null } & (
  { decision: ContactDecision } | IntroductionChange
);
export type Snapshot = {
  data?: InboxData;
  error?: string;
  notice?: string;
  deferred?: string;
  approval?: Approval;
};

function processed(data: InboxData, change: Decision, error?: string): Snapshot {
  const { id } = change;
  const incoming = data.incoming.filter((item) => item.id === id);
  const outgoing = data.outgoing.filter((item) => item.id === id);
  const uncertain = { data, error: error || "这条申请的状态有变化，请核对收件箱后再操作" };
  if (incoming.length + outgoing.length > 1) return uncertain;
  if ("decision" in change) {
    if (incoming[0]?.status !== change.decision) return uncertain;
    if (change.decision === "ignored") return { data, notice: "已跳过，对方不会收到通知。" };
    return { data, notice: "已同意申请。到「好友」里查看 TA 愿意分享的联系方式。" };
  }
  if (change.action === "defer") {
    if (error || incoming[0]?.status !== "pending") return uncertain;
    return { data, deferred: id, notice: "已先放着。TA 不会收到提醒，你可以稍后再决定。" };
  }
  if (change.action === "withdraw") {
    if (
      error ||
      incoming.length ||
      outgoing.length ||
      data.contacts.some((item) => item.grant_id === id)
    )
      return uncertain;
    return { data, notice: "已撤回，TA 的收件箱里不再显示这条申请。" };
  }
  const row = outgoing[0];
  const message = [change.original, change.message.trim()].filter(Boolean).join("\n");
  if (!row?.supplemented || row.message !== message) return uncertain;
  return { data, notice: "已补上留言。" };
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
      if ("decision" in change) await actions.decide(change.id, change.decision, signal);
      else await changeIntroductionRequest(change.id, change, signal);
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
