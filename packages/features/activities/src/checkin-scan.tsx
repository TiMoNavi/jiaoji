"use client";

/** 扫码落地页：登录后自动签到。 */
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { activityAction, clockText } from "./activity-api";
import { ApiFailure, errorText, loginUrl } from "@jiaoji/api-client";

function useCheckinScan() {
  const query = useSearchParams();
  const [message, setMessage] = useState("正在签到…");
  const [done, setDone] = useState(false);
  const sent = useRef(false);
  const event = query.get("event") ?? "";
  const activity = query.get("activity") ?? "";
  const token = query.get("t") ?? "";
  const code = query.get("code") ?? "";

  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    if (!event || !activity || !token) {
      setMessage("链接不完整，请重新扫现场屏幕上的二维码。");
      return;
    }
    activityAction(event, activity, "scan", { token }).then(
      (view) => {
        const at = view.kind === "checkin" ? view.data.checked_in_at : null;
        setDone(true);
        setMessage(at ? `签到成功（${clockText(at)}）` : "签到成功");
      },
      (failure) => {
        if (failure instanceof ApiFailure && failure.code === "unauthorized") {
          window.location.assign(loginUrl(`/checkin?${query}`));
          return;
        }
        setMessage(
          failure instanceof ApiFailure && failure.code === "not_found"
            ? "你还没有加入这场活动。先报名，再回来扫码。"
            : errorText(failure),
        );
      },
    );
  }, [event, activity, token, query]);

  return { code, done, message };
}

export function CheckinScan() {
  const { code, done, message } = useCheckinScan();
  return (
    <div className="act-screen">
      <h1>{done ? "✓" : "签到"}</h1>
      <p role="status">{message}</p>
      {code && (
        <a className="ev-primary" href={`/e/${encodeURIComponent(code)}`}>
          {done ? "进入活动主页" : "打开活动主页"}
        </a>
      )}
    </div>
  );
}
