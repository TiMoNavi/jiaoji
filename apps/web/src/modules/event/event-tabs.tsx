"use client";

/**
 * 活动主页的版式：海报和基本信息是一块（电脑上海报在左、信息在右，手机上海报在上、信息在下），
 * 下面是一条横向切换条，切换 广场 / 成员 / 活动 / 相册。
 * 广场和相册只有本场成员和主办方看得到；没入场的人看到的是一块提示。
 * 切换条吸顶可横滑；每一区第一次打开时才加载，之后保持住（发了一半的帖子不会丢）。
 */
import type { KeyboardEvent, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { usePeople } from "./people-orb";

export type EventTab = "plaza" | "people" | "about" | "album";

const LABELS: Record<EventTab, string> = {
  plaza: "广场",
  people: "成员",
  about: "活动",
  album: "相册",
};
const ORDER: EventTab[] = ["plaza", "people", "about", "album"];

export function EventTabs({
  poster,
  head,
  panels,
  actions,
  inside,
  defaultTab,
}: {
  poster: ReactNode;
  head: ReactNode;
  panels: Record<EventTab, ReactNode>;
  actions: ReactNode;
  /** 已入场的成员和主办方。其余人在广场和相册里只看到提示 */
  inside: boolean;
  defaultTab: EventTab;
}) {
  const peopleCount = usePeople().data?.total ?? 0;
  const [tab, setTab] = useState<EventTab>(defaultTab);
  const [seen, setSeen] = useState<Set<EventTab>>(() => new Set([defaultTab]));
  const bar = useRef<HTMLDivElement>(null);

  // 分享链接可以直接落在某一区：/e/CODE#people
  useEffect(() => {
    const wanted = window.location.hash.slice(1);
    const match = ORDER.find((id) => id === wanted);
    if (match) {
      setTab(match);
      setSeen((current) => new Set(current).add(match));
    }
  }, []);

  function choose(next: EventTab) {
    setTab(next);
    setSeen((current) => new Set(current).add(next));
    window.history.replaceState(
      null,
      "",
      next === defaultTab ? window.location.pathname + window.location.search : `#${next}`,
    );
    // 切换条已经吸在顶上时，换区后让新的内容从头开始看
    requestAnimationFrame(() => {
      if (bar.current && bar.current.getBoundingClientRect().top <= 1) {
        bar.current.scrollIntoView({ block: "start" });
      }
    });
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button"));
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const target = buttons[(index + step + buttons.length) % buttons.length];
    if (!target) return;
    event.preventDefault();
    target.focus();
    target.click();
  }

  return (
    <div className="ev-page" data-tab={tab}>
      <section className="ev-pane-poster" aria-label="活动海报">
        {poster}
      </section>

      <div className="ev-detail">
        <div className="ev-head">{head}</div>

        <div
          ref={bar}
          className="ev-tabs"
          role="tablist"
          aria-label="活动内容"
          onKeyDown={onKeyDown}
        >
          {ORDER.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`ev-tab-${id}`}
              aria-selected={tab === id}
              aria-controls={`ev-panel-${id}`}
              className="ev-tab"
              onClick={() => choose(id)}
            >
              {LABELS[id]}
              {id === "people" && peopleCount > 0 && <em>{peopleCount}</em>}
            </button>
          ))}
        </div>

        {ORDER.map((id) => (
          <section
            key={id}
            className="ev-pane"
            id={`ev-panel-${id}`}
            data-id={id}
            role="tabpanel"
            aria-labelledby={`ev-tab-${id}`}
            hidden={tab !== id}
          >
            {(id === "plaza" || id === "album") && !inside ? (
              <Locked what={id === "plaza" ? "广场" : "相册"} />
            ) : (
              seen.has(id) && panels[id]
            )}
          </section>
        ))}

        {actions}
      </div>
    </div>
  );
}

/** 没入场的人：说明为什么看不到，底部的报名按钮就是入口 */
function Locked({ what }: { what: string }) {
  return (
    <div className="ev-locked">
      <b aria-hidden="true">🔒</b>
      <h2>报名入场后才能看{what}</h2>
      <p>
        {what === "广场"
          ? "广场是本场活动的成员交流的地方：发图文、评论、点赞，主办方的通知也会放在这里。"
          : "相册汇集了大家在广场里分享的照片。"}
      </p>
    </div>
  );
}
