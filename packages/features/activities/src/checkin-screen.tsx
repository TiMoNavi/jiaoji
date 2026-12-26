"use client";

/** 签到大屏：定时更换的二维码和实时人数。 */
import type { CheckinCode, OwnedEvent } from "@jiaoji/schema";
import qrcode from "qrcode-generator";
import { useEffect, useState } from "react";
import { useActivities } from "./activity-api";
import { api, errorText } from "@jiaoji/api-client";

function loadCheckinCode(eventId: string, activityId: string) {
  return Promise.all([
    // 工作人员读不到活动管理信息，邀请码从链接里带过来
    api<OwnedEvent>(`/events/${eventId}`).catch(() => ({
      code: new URLSearchParams(window.location.search).get("code"),
    })),
    api<CheckinCode>(`/events/${eventId}/activities/${activityId}/code`),
  ]);
}

function useCheckinScreen(eventId: string, activityId: string) {
  const { items } = useActivities(eventId, 5_000);
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const activity = items?.find((item) => item.id === activityId);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    async function refresh() {
      try {
        const [event, code] = await loadCheckinCode(eventId, activityId);
        if (stopped) return;
        const query = new URLSearchParams({
          event: eventId,
          activity: activityId,
          code: event.code ?? "",
          t: code.token,
        });
        setUrl(`${window.location.origin}/checkin?${query}`);
        setError("");
        timer = setTimeout(refresh, code.refresh_in * 1000 + 200);
      } catch (failure) {
        if (stopped) return;
        setUrl("");
        setError(errorText(failure));
        timer = setTimeout(refresh, 5_000);
      }
    }
    void refresh();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [eventId, activityId]);
  return { url, error, activity };
}

export function CheckinScreen({ eventId, activityId }: { eventId: string; activityId: string }) {
  const { url, error, activity } = useCheckinScreen(eventId, activityId);
  return (
    <div className="act-screen">
      <h1>{activity?.title ?? "签到"}</h1>
      <p>用手机扫码签到</p>
      {url && activity?.open !== false && <Qr value={url} />}
      {activity?.open === false && <p>签到已经关闭。</p>}
      {activity?.kind === "checkin" && (
        <p className="act-count">
          <b>{activity.data.present?.length ?? 0}</b> / {activity.data.expected ?? 0}
        </p>
      )}
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
      <a className="ev-ghost" href={`/organizer/${eventId}`}>
        返回管理页
      </a>
    </div>
  );
}

function Qr({ value }: { value: string }) {
  const code = qrcode(0, "M");
  code.addData(value);
  code.make();
  const size = code.getModuleCount();
  let path = "";
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      if (code.isDark(row, column)) path += `M${column} ${row}h1v1h-1z`;
    }
  }
  return (
    <svg
      className="act-qr"
      role="img"
      aria-label="签到二维码"
      data-url={value}
      viewBox={`-2 -2 ${size + 4} ${size + 4}`}
    >
      <rect x={-2} y={-2} width={size + 4} height={size + 4} fill="#fff" />
      <path d={path} fill="#17142e" />
    </svg>
  );
}
