import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { RequestCard, DecisionButtons } from "./request";
import { SenderActions } from "./sender";
import type { Mailbox } from "./mailbox";
import type { Row } from "./rows";

export type PanelProps = {
  eventId: string;
  tab: "incoming" | "outgoing";
  onChange: () => void;
};

function status(row: Row) {
  if (row.state === "connected") return "已是好友";
  if (row.state === "sent") return "已发出申请";
  if (row.state === "pending") return "TA 想认识你";
  return row.state === "ignored" ? "已跳过" : "暂时无法查看";
}

export function InboxPanelRows({ state }: { state: Mailbox }) {
  const [expanded, show] = useState("");
  const current = useRef<HTMLDivElement>(null);
  // 只在本人点开时定位一次。来信卡片进入视野后才会按当前授权加载。
  useEffect(() => {
    if (expanded) current.current?.scrollIntoView({ block: "start", behavior: "instant" });
  }, [expanded]);
  return state.rows.map((row) => {
    const open = row.id === expanded;
    return (
      <div
        ref={open ? current : undefined}
        className="mail-compact"
        key={row.id}
        data-pending={row.item?.status === "pending" ? "" : undefined}
      >
        <div className="mail-summary">
          <div>
            <strong>{row.name}</strong>
            <small>{status(row)}</small>
          </div>
          <button
            className="mail-link"
            aria-expanded={open}
            disabled={state.busy}
            onClick={() => show(open ? "" : row.id)}
          >
            {open ? "收起" : "详情"} <ChevronDown size={16} />
          </button>
        </div>
        {open ? (
          <RequestCard row={row} state={state} />
        ) : (
          <CompactActions row={row} state={state} />
        )}
      </div>
    );
  });
}

function CompactActions({ row, state }: { row: Row; state: Mailbox }) {
  if (row.state === "pending")
    return (
      <>
        <p className="mail-note">{row.item?.message}</p>
        <DecisionButtons row={row} state={state} />
      </>
    );
  return row.state === "sent" ? <SenderActions row={row} state={state} /> : null;
}
