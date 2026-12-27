import { useEffect } from "react";
import { X } from "lucide-react";
import type { DiscoveryPerson } from "@jiaoji/schema";
import type { Notice, Panel } from "./result";

type Props = { notice: Notice; dismiss: () => void; open: (panel: Panel) => void };

export function RequestNotice({ notice, dismiss, open }: Props) {
  useEffect(() => {
    if (notice.problem) return;
    const timeout = setTimeout(dismiss, 7_000);
    return () => clearTimeout(timeout);
  }, [notice, dismiss]);
  const { action, href } = notice;
  const choose = () => {
    dismiss();
    if (action) open(action.panel);
  };
  return (
    <div className="jr-notice" role={notice.problem ? "alert" : "status"}>
      <span>{notice.text}</span>
      {href && <a href={href}>看看</a>}
      {action && (
        <button type="button" onClick={choose}>
          {action.label}
        </button>
      )}
      <button type="button" onClick={dismiss} aria-label="关闭提醒">
        <X size={17} aria-hidden />
      </button>
    </div>
  );
}

export function WithdrawNotice({ person, undo }: { person: DiscoveryPerson; undo: () => boolean }) {
  return (
    <div className="jr-notice jr-pending" role="status">
      <span>
        正在告诉{person.display_name}，你想认识 TA<small>4 秒内可撤回，滑下一张就发出</small>
      </span>
      <button type="button" onClick={undo}>
        撤回
      </button>
    </div>
  );
}

export function SendingNotice() {
  return (
    <div className="jr-notice" role="status">
      <span>正在发送请求…</span>
    </div>
  );
}
