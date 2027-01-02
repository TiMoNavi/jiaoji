"use client";

import { ApiFailure, errorText, loginUrl } from "@jiaoji/api-client";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ActivityView } from "@jiaoji/schema";
import { actionSender } from "./manage/network";
import { checkinUrl, receiptText, scanFrom } from "./manage/routes";
import "./checkin.css";

type Target = NonNullable<ReturnType<typeof scanFrom>>;
type Receipt = { done: boolean; message: string; retry?: boolean; title?: string };

function result(view: ActivityView): Receipt {
  if (view.kind !== "checkin" || !view.data.checked_in_at || view.data.historical) {
    return { done: false, message: "没有查到本次记录，请重新扫描现场的签到码。" };
  }
  return {
    done: true,
    title: [view.title, view.data.session_label].filter(Boolean).join(" · "),
    message: receiptText(view.data.checked_in_at, view.data.source),
  };
}

function rejection(error: unknown, target: Target): Receipt {
  if (error instanceof ApiFailure) {
    if (error.code === "unauthorized") {
      window.location.replace(loginUrl(checkinUrl("", target)));
      return { done: false, message: "请先登录，登录后会返回这里继续签到。" };
    }
    if (error.code === "not_found")
      return {
        done: false,
        message: "尚未入场或签到场次已变更。请打开活动主页核对报名状态，再重新扫码。",
      };
    if (error.code === "network")
      return {
        done: false,
        retry: true,
        message: "网络中断，未能确认记录。请重试，同一场次不会重复签到。",
      };
    if (error.code === "validation_failed")
      return { done: false, message: "签到码已失效，请重新扫现场屏幕上的二维码。" };
  }
  return { done: false, message: errorText(error) + "，请核对场次或联系工作人员。" };
}

function useScan(target: Target) {
  const [{ eventId, activityId, token, code }] = useState(target);
  const [send] = useState(actionSender);
  const pending = useRef<Promise<ActivityView> | null>(null);
  const [round, setRound] = useState(0);
  const [receipt, setReceipt] = useState<Receipt>();
  useEffect(() => {
    let stopped = false;
    pending.current ??= send(eventId, activityId, "scan", { token });
    pending.current.then(
      (view) => {
        if (!stopped) setReceipt(result(view));
      },
      (error) => {
        if (!stopped) setReceipt(rejection(error, { eventId, activityId, token, code }));
      },
    );
    return () => {
      stopped = true;
    };
  }, [round, send, eventId, activityId, token, code]);
  return {
    receipt,
    retry: () => {
      pending.current = null;
      setReceipt(undefined);
      setRound((n) => n + 1);
    },
  };
}

export function CheckinScan() {
  const target = scanFrom(useSearchParams());
  if (!target)
    return (
      <section className="act-screen ec-receipt">
        <h1>签到</h1>
        <p role="alert">链接不完整，请重新扫现场屏幕上的二维码。</p>
        <a className="ev-ghost" href="/events">
          去我的活动
        </a>
      </section>
    );
  return <ScanResult key={checkinUrl("", target)} target={target} />;
}

function ScanResult({ target }: { target: Target }) {
  const { receipt, retry } = useScan(target);
  return (
    <section className="act-screen ec-receipt">
      <span className="ec-indicator" data-done={receipt?.done} aria-hidden="true">
        {receipt?.done ? "✓" : receipt ? "!" : "…"}
      </span>
      <h1>{receipt?.title || "现场签到"}</h1>
      <p role="status">{receipt?.message ?? "正在核对你的签到记录…"}</p>
      {receipt?.done && <small>显示首次签到的当地时间，重复扫码不会多记。</small>}
      {receipt?.retry && (
        <button type="button" className="ev-primary" onClick={retry}>
          重试签到
        </button>
      )}
      {receipt && (
        <a
          className={receipt.done ? "ev-primary" : "ev-ghost"}
          href={target.code ? "/e/" + target.code : "/events"}
        >
          {!target.code ? "去我的活动" : receipt.done ? "进入活动主页" : "打开活动主页"}
        </a>
      )}
    </section>
  );
}
