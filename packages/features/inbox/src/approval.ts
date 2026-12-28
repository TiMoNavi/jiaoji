import type { Decision, Snapshot } from "./refresh";
import { validId } from "./route";
import { resolveInbox, type Row } from "./rows";

export type Approval = {
  id: string;
  reveal: (node: HTMLElement | null) => void;
};

function matches(row: Row, { data, notice }: Snapshot) {
  if (!data || !notice || !validId(row.item?.requesterId)) return false;
  const current = resolveInbox(data, {}, "incoming").rows.find((item) => item.id === row.id);
  return (
    current?.state === "connected" &&
    current.contact?.user_id === row.item.requesterId &&
    current.item?.event_id === row.item.event_id
  );
}

// 卡片会在同意后缩短并重新排序。只跟随本人刚刚完成的动作，不响应布局引发的滚动。
export function followApproval(change?: Decision, row?: Row) {
  if (!row || !change || !("decision" in change) || change.decision !== "accepted") return;
  if (row.id !== change.id || row.state !== "pending") return;
  const controller = new AbortController();
  const { signal } = controller;
  const stop = () => controller.abort();
  for (const event of ["pointerdown", "keydown", "wheel", "touchmove"])
    window.addEventListener(event, stop, { capture: true, passive: true, signal });
  window.addEventListener("blur", stop, { signal });
  function confirm(snapshot: Snapshot): Approval | undefined {
    if (signal.aborted || document.hidden || !row || !matches(row, snapshot)) return;
    let shown = false;
    return {
      id: row.id,
      reveal(node) {
        if (!node || shown || document.hidden) return;
        shown = true;
        node.scrollIntoView({ block: "start", behavior: "instant" });
      },
    };
  }
  return { confirm, stop };
}
