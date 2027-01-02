import { visibleWrite } from "@jiaoji/web-kit/contacts";
import { loadTarget, deliver, type Source } from "./service";
import { api } from "@jiaoji/api-client";

export class EditorChanged extends Error {
  constructor() {
    super("登录账号已变化，请返回活动重新选择。");
  }
}

/** 直接打开申请页可能没有绑定发起人的推荐号，不能只检查对方是否仍在本场。 */
export async function checkEditor(editor: string, signal: AbortSignal) {
  const limit = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
  const account = await api<{ id: string }>("/account/me", "GET", undefined, limit);
  limit.throwIfAborted();
  if (!editor || account?.id !== editor) throw new EditorChanged();
}

export function deliverByEditor(
  editor: string,
  source: Source,
  message: string,
  requestId: string,
  signal: AbortSignal,
) {
  return visibleWrite(signal, async (active) => {
    await loadTarget(source, active);
    active.throwIfAborted();
    await checkEditor(editor, active);
    active.throwIfAborted();
    return deliver(source, message, requestId, active);
  });
}
