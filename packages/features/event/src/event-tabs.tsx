"use client";

/** 邀请页保留每个打开过的标签，避免切换时丢掉未提交的内容。 */
import { widgetEntries, type PublicEvent, type WidgetKind } from "@jiaoji/schema";
import type { KeyboardEvent, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { CloudState, blockProp, PropIcon } from "@jiaoji/web-kit/sky";
import { usePeople } from "./people-orb";
import { ComponentPage, moduleFor } from "./member/entries";

type BasicTab = "live" | "people" | "about";
export type EventTab = BasicTab | WidgetKind;
type EventTabsProps = {
  poster: ReactNode;
  head: ReactNode;
  panels: Record<BasicTab, ReactNode>;
  actions: ReactNode;
  inside: boolean;
  settings: PublicEvent["settings"];
  eventId?: string;
  organizer: boolean;
};
type Section = { id: EventTab; label: string; locked?: string; icon?: string };

export function invitationSections(settings: EventTabsProps["settings"], inside: boolean) {
  const sections: Section[] = [
    { id: "people", label: "成员", icon: "team" },
    { id: "about", label: "活动", icon: "ticket" },
  ];
  if (inside) sections.unshift({ id: "live", label: "现场", icon: "flagGoal" });
  const first: Section[] = [];
  for (const item of widgetEntries(settings)) {
    const tab = moduleFor(item.kind)?.invitation;
    if (!tab || !item.open) continue;
    const group = tab.position === "first" ? first : sections;
    group.push({
      id: item.kind,
      label: item.title,
      locked: tab.locked,
      icon: blockProp(item.kind),
    });
  }
  return [...first, ...sections];
}

function useEventTabs({ settings, inside }: EventTabsProps) {
  const sections = invitationSections(settings, inside);
  const tabIds = sections.map((item) => item.id);
  const peopleCount = usePeople().data?.total ?? 0;
  const first = inside ? (tabIds[0] ?? "about") : "about";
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
      {sections.map(({ id, label, icon }) => (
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
          {icon && <PropIcon name={icon} />}
          {label}
          {id === "people" && peopleCount > 0 && <em>{peopleCount}</em>}
        </button>
      ))}
    </div>
  );
}

export function EventTabs(props: EventTabsProps) {
  const { poster, head, actions } = props;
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
        {sections.map(({ id, label, locked }) => (
          <section
            key={id}
            className="ev-pane"
            id={`ev-panel-${id}`}
            data-id={id}
            role="tabpanel"
            aria-labelledby={`ev-tab-${id}`}
            hidden={tab !== id}
          >
            {seen.has(id) && (
              <SectionBody
                {...props}
                item={{ id, label, locked }}
                onClose={() => navigation.choose("about")}
              />
            )}
          </section>
        ))}

        {actions}
      </div>
    </div>
  );
}

function SectionBody({
  item,
  panels,
  inside,
  eventId,
  organizer,
  settings,
  onClose,
}: EventTabsProps & { item: Section; onClose: () => void }) {
  const { id, label, locked } = item;
  if (id === "people" || id === "live" || id === "about") return panels[id];
  if (inside && eventId)
    return (
      <ComponentPage
        kind={id}
        eventId={eventId}
        organizer={organizer}
        settings={settings}
        onClose={onClose}
      />
    );
  return (
    <CloudState className="ev-locked">
      <h2>报名入场后才能看{label}</h2>
      <p>{locked}</p>
    </CloudState>
  );
}
