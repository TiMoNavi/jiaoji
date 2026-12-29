import { refresh, type Actions, type Decision, type Snapshot } from "./refresh";
import type { Tab } from "./route";
import { followApproval } from "./approval";
import type { Row } from "./rows";

type View = { tab: Tab; pinned?: string };
type Hooks = {
  hide: () => void;
  start: () => void;
  commit: (snapshot: Snapshot) => void;
};

export function mailboxLoader(actions: Actions, hooks: Hooks) {
  let current: AbortController | undefined;
  let writing = false;
  function cancel() {
    current?.abort();
    current = undefined;
    writing = false;
  }
  async function update(change?: Decision, row?: Row) {
    if (current) return;
    const operation = (current = new AbortController());
    writing = !!change;
    if (!change || ("action" in change && change.action === "disconnect")) hooks.hide();
    const follow = followApproval(change, row);
    hooks.start();
    try {
      const fresh = await refresh(actions, operation.signal, change);
      if (operation.signal.aborted) return;
      if (follow) fresh.approval = follow.confirm(fresh);
      hooks.commit(fresh);
      return fresh;
    } catch {
      if (!operation.signal.aborted) hooks.commit({ error: "收件箱暂不可用，请刷新后重试" });
    } finally {
      follow?.stop();
      if (current === operation) {
        current = undefined;
        writing = false;
      }
    }
  }
  function switchTab(tab: Tab, view: View) {
    if (writing || (tab === view.tab && !view.pinned)) return false;
    cancel();
    void update();
    return true;
  }
  return { cancel, update, switchTab, load: () => void update() };
}
