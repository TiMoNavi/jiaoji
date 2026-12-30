"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiFailure } from "@jiaoji/api-client";
import type { NotificationItem } from "@jiaoji/schema";
import { actOnNotification, latestParticipation, type Participation } from "./requests";
import { useRequest } from "./state";
import "./news.css";

function useParticipationNews(card: Participation) {
  const { eventId } = card;
  const [item, setItem] = useState<NotificationItem>();
  const [receipt, setReceipt] = useState<{ id: string; text: string }>();
  const { run, busy, error } = useRequest();
  const reload = useCallback(() => {
    void run(async (signal) => {
      const latest = await latestParticipation(eventId, signal);
      signal.throwIfAborted();
      setItem(latest);
    });
  }, [eventId, run]);
  useEffect(() => {
    reload();
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [reload]);
  function open() {
    if (!item) return;
    void run(async (signal) => {
      const result = await actOnNotification(eventId, { item, mode: "open" }, signal, card);
      signal.throwIfAborted();
      if (result.receipt) return setReceipt({ id: item.id, text: result.receipt });
      if (!result.href) {
        setItem(undefined);
        throw new ApiFailure("gone", result.message ?? "通知有变化，请刷新我的活动。");
      }
      if (result.mark) setItem({ ...item, read_at: new Date().toISOString() });
      window.location.assign(result.href);
    });
  }
  return { item, receipt, busy, error, reload, open };
}

function ParticipationButton(card: Participation) {
  const { item, receipt, busy, error, reload, open } = useParticipationNews(card);
  if (error)
    return (
      <div className="mh-news" role="alert">
        {error}{" "}
        <button type="button" disabled={busy} onClick={reload}>
          重试
        </button>
      </div>
    );
  if (!item) return null;
  if (receipt?.id === item.id)
    return (
      <p className="mh-news" role="status">
        {receipt.text}
      </p>
    );
  return (
    <div className="mh-news" aria-busy={busy}>
      <button type="button" className="mh-participation" disabled={busy} onClick={open}>
        {!item.read_at && <span className="mh-news-unread" />}
        {item.read_at ? "已读" : "未读"} · {item.title}
        <span aria-hidden="true"> →</span>
      </button>
    </div>
  );
}

/** 未入场和已取消的场次没有主页通知中心，只提供本人的报名进展。 */
export function ParticipationNews(card: Participation) {
  return <ParticipationButton key={card.eventId + "/" + card.eventHref} {...card} />;
}
