"use client";

import type { EventSummary, MyEvents } from "@jiaoji/schema";
import { Input } from "@jiaoji/ui";
import { useEffect, useState } from "react";
import { api, ApiFailure, errorText } from "./api";
import { describeTime } from "./format";
import { LoginPrompt } from "./shell";

function badge(item: EventSummary) {
  if (item.role === "member") return item.state === "pending" ? "待审批" : "已报名";
  return item.status === "draft" ? "草稿" : `${item.member_count} 人已报名`;
}

function Card({ item }: { item: EventSummary }) {
  const href = item.role === "organizer" ? `/organizer/${item.id}` : `/e/${item.code}`;
  const time = describeTime(item.starts_at, item.ends_at);
  return (
    <li>
      <a className="ap-card ap-event" href={href}>
        <div>
          <h3>{item.title || "还没起名字的活动"}</h3>
          <p className="ap-hint">
            {time.date}
            {item.location && ` · ${item.location}`}
          </p>
        </div>
        <span className="ap-badge" data-state={item.status === "draft" ? "draft" : item.state}>
          {badge(item)}
        </span>
      </a>
    </li>
  );
}

function Group({ title, items, empty }: { title: string; items: EventSummary[]; empty: string }) {
  return (
    <section>
      <h2>{title}</h2>
      {items.length === 0 ? (
        <p className="ap-empty">{empty}</p>
      ) : (
        <ul className="ap-list">
          {items.map((item) => (
            <Card key={item.id} item={item} />
          ))}
        </ul>
      )}
    </section>
  );
}

export function MyEventList() {
  const [data, setData] = useState<MyEvents | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");

  useEffect(() => {
    api<MyEvents>("/events").then(setData, (failure) => {
      if (failure instanceof ApiFailure && failure.code === "unauthorized") setSignedOut(true);
      else setError(errorText(failure));
    });
  }, []);

  if (signedOut) return <LoginPrompt returnTo="/events" />;

  return (
    <div className="ap-stack">
      <div className="ap-title">
        <h1>我的活动</h1>
        <a className="ev-primary" href="/organizer/new">
          创建活动
        </a>
      </div>

      <form
        className="ap-card ap-code"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.trim()) window.location.assign(`/e/${code.trim().toUpperCase()}`);
        }}
      >
        <Input
          aria-label="邀请码"
          placeholder="有邀请码？在这里输入"
          maxLength={8}
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <button type="submit" className="ev-ghost" disabled={code.trim().length < 6}>
          打开活动
        </button>
      </form>

      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
      {!data && !error && <p role="status">正在加载…</p>}
      {data && (
        <>
          <Group title="我主办的" items={data.organized} empty="还没有。点“创建活动”开始。" />
          <Group title="我参加的" items={data.joined} empty="还没有。拿到邀请码就能加入。" />
        </>
      )}
    </div>
  );
}
