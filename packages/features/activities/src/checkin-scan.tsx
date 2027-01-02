"use client";

import { Cloud } from "@jiaoji/web-kit/sky";
import { ApiFailure, errorText, loginUrl } from "@jiaoji/api-client";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ActivityView } from "@jiaoji/schema";
import { actionSender } from "./manage/network";
import { scanReceipt, type Receipt } from "./modules/checkin/receipt";
import { checkinUrl, scanFrom } from "./manage/routes";
import { ScanResponse } from "./modules/checkin/scan-response";
import "./checkin.css";

type Target = NonNullable<ReturnType<typeof scanFrom>>;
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
        if (!stopped) setReceipt(scanReceipt(view, activityId));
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
        <Cloud pose="find" className="sky-float" eager />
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
  return <ScanResponse code={target.code} receipt={receipt} retry={retry} />;
}
