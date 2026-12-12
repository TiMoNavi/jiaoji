"use client";

/**
 * 活动主页的分区和横向切换条：海报 / 基本信息 / 日程 / 人员。
 * - 手机（页面窄）：一次只显示一个区，默认先看海报；切换条吸在顶部，可以横向滑动。
 * - 电脑（页面宽）：海报固定在左边，右边是标题、关键信息和切换条，切换条只管 信息 / 日程 / 人员。
 * 显示哪一区完全由 data-tab 和样式决定，所以服务端渲染的第一屏和客户端一致，不会闪。
 */
import type { KeyboardEvent, ReactNode } from "react";
import { useEffect, useState } from "react";
import { usePeople } from "./people-orb";

export type EventTab = "poster" | "info" | "agenda" | "people";

const LABELS: Record<EventTab, string> = {
  poster: "海报",
  info: "基本信息",
  agenda: "日程",
  people: "人员",
};

export function EventTabs({
  poster,
  head,
  info,
  agenda,
  people,
  actions,
}: {
  poster: ReactNode;
  head: ReactNode;
  info: ReactNode;
  /** 没有日程时不传，切换条上也不出现这一项 */
  agenda?: ReactNode;
  people: ReactNode;
  actions: ReactNode;
}) {
  const peopleCount = usePeople().data?.total ?? 0;
  const [tab, setTab] = useState<EventTab>("poster");
  const tabs: EventTab[] = agenda
    ? ["poster", "info", "agenda", "people"]
    : ["poster", "info", "people"];

  // 分享链接可以直接落在某一区：/e/CODE#people
  useEffect(() => {
    const wanted = window.location.hash.slice(1) as EventTab;
    if (tabs.includes(wanted)) setTab(wanted);
  }, []);

  function choose(next: EventTab) {
    setTab(next);
    window.history.replaceState(
      null,
      "",
      next === "poster" ? window.location.pathname + window.location.search : `#${next}`,
    );
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    const buttons = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>("button"),
    ).filter((button) => button.offsetParent !== null);
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const target = buttons[(index + step + buttons.length) % buttons.length];
    if (!target) return;
    event.preventDefault();
    target.focus();
    target.click();
  }

  return (
    <div className="ev-page" data-tab={tab}>
      <section className="ev-pane ev-pane-poster" data-id="poster" aria-label="活动海报">
        {poster}
      </section>

      <div className="ev-detail">
        <div className="ev-tabs" role="tablist" aria-label="活动内容" onKeyDown={onKeyDown}>
          {tabs.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`ev-tab-${id}`}
              aria-selected={tab === id}
              aria-controls={`ev-panel-${id}`}
              data-id={id}
              className="ev-tab"
              onClick={() => choose(id)}
            >
              {LABELS[id]}
              {id === "people" && peopleCount > 0 && <em>{peopleCount}</em>}
            </button>
          ))}
        </div>

        <div className="ev-head">{head}</div>

        <section
          className="ev-pane"
          id="ev-panel-info"
          data-id="info"
          role="tabpanel"
          aria-labelledby="ev-tab-info"
        >
          {info}
        </section>
        {agenda && (
          <section
            className="ev-pane"
            id="ev-panel-agenda"
            data-id="agenda"
            role="tabpanel"
            aria-labelledby="ev-tab-agenda"
          >
            {agenda}
          </section>
        )}
        <section
          className="ev-pane"
          id="ev-panel-people"
          data-id="people"
          role="tabpanel"
          aria-labelledby="ev-tab-people"
        >
          {people}
        </section>

        {actions}
      </div>
    </div>
  );
}
