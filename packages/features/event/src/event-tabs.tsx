"use client";

/**
 * 活动主页的版式：海报和基本信息是一块（电脑上海报在左、信息在右，手机上海报在上、信息在下），
 * 下面是一条横向切换条，切换 广场 / 成员 / 活动 / 相册。
 * 广场和相册只有本场成员和主办方看得到；没入场的人看到的是一块提示。
 * 切换条吸顶可横滑；每一区第一次打开时才加载，之后保持住（发了一半的帖子不会丢）。
 */
import type { EventSettings } from "@jiaoji/schema";
import type { KeyboardEvent, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { usePeople } from "./people-orb";

export type EventTab = "plaza" | "live" | "people" | "about" | "album";

/**
 * 板块注册表：以后加新板块（投票、签到…）在这里加一项、在 event-home 里给一个 panel 即可。
 * - insideOnly：只有已入场的成员和主办方能看，没入场的人看到提示；
 * - enabled：主办方在活动设置里能不能关掉它（关了就不出现在切换条里）。
 */
const SECTIONS: {
  id: EventTab;
  label: string;
  insideOnly: boolean;
  enabled: (settings: EventSettings, inside: boolean) => boolean;
}[] = [
  { id: "plaza", label: "广场", insideOnly: true, enabled: (s) => s.plaza.enabled },
  // 日程和签到只给本场的人，没入场的不显示这一页
  { id: "live", label: "现场", insideOnly: true, enabled: (_, inside) => inside },
  { id: "people", label: "成员", insideOnly: false, enabled: () => true },
  { id: "about", label: "活动", insideOnly: false, enabled: () => true },
  {
    id: "album",
    label: "相册",
    insideOnly: true,
    enabled: (s) => s.plaza.enabled && s.album.enabled,
  },
];

type EventTabsProps = {
  poster: ReactNode;
  head: ReactNode;
  panels: Record<EventTab, ReactNode>;
  actions: ReactNode;
  /** 已入场的成员和主办方。其余人在广场和相册里只看到提示 */
  inside: boolean;
  settings: EventSettings;
  defaultTab: EventTab;
};

function useEventTabs({ settings, inside, defaultTab }: EventTabsProps) {
  const sections = SECTIONS.filter((section) => section.enabled(settings, inside));
  const tabIds = sections.map((section) => section.id);
  const peopleCount = usePeople().data?.total ?? 0;
  const first = tabIds.includes(defaultTab) ? defaultTab : (tabIds[0] ?? "about");
  const [tab, setTab] = useState<EventTab>(first);
  const [seen, setSeen] = useState<Set<EventTab>>(() => new Set([first]));
  const bar = useRef<HTMLDivElement>(null);

  // 分享链接可以直接落在某一区：/e/CODE#people
  useEffect(() => {
    const wanted = window.location.hash.slice(1);
    const match = tabIds.find((id) => id === wanted);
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
      next === first ? window.location.pathname + window.location.search : `#${next}`,
    );
    // 切换条已经吸在顶上时，换区后让新的内容从头开始看
    requestAnimationFrame(() => {
      if (bar.current && bar.current.getBoundingClientRect().top <= 1) {
        bar.current.scrollIntoView({ block: "start" });
      }
    });
  }
  return { tab, seen, bar, choose, peopleCount, sections };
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

function TabBar({ tab, bar, choose, peopleCount, sections }: ReturnType<typeof useEventTabs>) {
  return (
    <div ref={bar} className="ev-tabs" role="tablist" aria-label="活动内容" onKeyDown={onKeyDown}>
      {sections.map(({ id, label }) => (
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
          {label}
          {id === "people" && peopleCount > 0 && <em>{peopleCount}</em>}
        </button>
      ))}
    </div>
  );
}

export function EventTabs(props: EventTabsProps) {
  const { poster, head, inside, panels, actions } = props;
  const navigation = useEventTabs(props);
  const { tab, seen, sections } = navigation;
  return (
    <div className="ev-page" data-tab={tab}>
      <section className="ev-pane-poster" aria-label="活动海报">
        {poster}
      </section>

      <div className="ev-detail">
        <div className="ev-head">{head}</div>

        <TabBar {...navigation} />
        {sections.map(({ id, label, insideOnly }) => (
          <section
            key={id}
            className="ev-pane"
            id={`ev-panel-${id}`}
            data-id={id}
            role="tabpanel"
            aria-labelledby={`ev-tab-${id}`}
            hidden={tab !== id}
          >
            {insideOnly && !inside ? <Locked what={label} /> : seen.has(id) && panels[id]}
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
