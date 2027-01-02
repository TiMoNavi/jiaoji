import { useEffect } from "react";
import { X } from "lucide-react";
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
      {href && <a href={href}>收件箱</a>}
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
