"use client";

import { useState } from "react";
import { Bell, ChevronRight, ClipboardPenLine, MessagesSquare, Users } from "lucide-react";
import type { DiscoveryFeed } from "@jiaoji/schema";
import { useDiscovery } from "./watch";
import { Back, Status, goBack, type Navigation } from "./entry";
import { discoverLink } from "./route";
import { canRecruit, canTalk } from "./choices";
import type { Ready } from "./load";
import { currentKind, Filters } from "./filters";
import { ActivityCard, enabled } from "./activities";
import { PersonCard } from "./people";
import { activeNeeds } from "./needs";
import { NeedManager } from "./editor";
import { QuietDialog } from "./quiet";
import "./discover.css";
import "./cards.css";
import "./dialogs.css";

type Props = Navigation & { page: Ready };

function Caption({ page }: { page: Ready }) {
  const { home, team } = page;
  const phase = home.phases.find((row) => row.id === home.current_phase);
  const upcoming =
    home.poster.starts_at && Date.parse(home.as_of) < Date.parse(home.poster.starts_at);
  const label = home.ended ? "活动已结束" : upcoming ? "活动开始前" : (phase?.label ?? "本场活动");
  const title = team ? "从队伍找人" : home.ended ? "本场回顾" : "本场发现";
  const text = home.ended
    ? "只回看仍有权查看的内容，不能发起新的介绍。"
    : team
      ? team.name + " · 还差 " + team.remaining + " 人"
      : home.recommend.goal;
  return (
    <header className="jd-caption">
      <div>
        <span className="jd-phase">{label}</span>
        <span>{home.poster.title}</span>
      </div>
      <h1>{title}</h1>
      {text && <p>{text}</p>}
    </header>
  );
}

function Shortcuts({ page }: { page: Ready }) {
  const { home, team, route } = page;
  return (
    <>
      {canTalk(home) && (
        <a href={"/find?event=" + route.event}>
          <MessagesSquare size={17} />
          对话找人
          <ChevronRight size={16} />
        </a>
      )}
      {(team || canRecruit(home)) && (
        <a href={discoverLink({ event: route.event, via: team ? "discover" : "team" })}>
          <Users size={17} />
          {team ? "本场发现" : "队伍找人"}
          <ChevronRight size={16} />
        </a>
      )}
    </>
  );
}

function PreferencesButton({ open }: { open: () => void }) {
  return (
    <button onClick={open}>
      <Bell size={17} />
      被推荐设置
      <ChevronRight size={16} />
    </button>
  );
}
function More({ page, refresh, select }: Props) {
  const { home, route, needs } = page;
  const [drawer, open] = useState<"needs" | "settings">();
  const close = () => open(undefined);
  const active = activeNeeds(needs?.items ?? []);
  return (
    <aside className="jd-tools" aria-label="本场找人选项">
      {needs ? (
        <button onClick={() => open("needs")}>
          <ClipboardPenLine size={18} />
          我需要{active.length > 0 && <span>{active.length}</span>}
          <ChevronRight size={16} />
        </button>
      ) : (
        <button onClick={refresh}>需要读取失败，点此重试</button>
      )}
      {!home.ended && <PreferencesButton open={() => open("settings")} />}
      <Shortcuts page={page} />
      {drawer === "needs" && needs && (
        <NeedManager
          event={route.event}
          needs={needs}
          refresh={refresh}
          dismiss={close}
          saved={(item) =>
            item.status !== "active" && item.id === route.direction
              ? select({ ...route, direction: undefined })
              : refresh()
          }
        />
      )}
      {drawer === "settings" && <QuietDialog close={close} />}
    </aside>
  );
}

function Empty({ page, select }: Props) {
  const { route, team, back, home } = page;
  const filtered = !!currentKind(page) || !!route.direction || route.gap !== undefined;
  const schedule = enabled(page, "session");
  const text = home.ended
    ? "暂时没有可以回看的内容"
    : filtered
      ? "这个方向暂时没有合适的结果"
      : "暂时没有合适的推荐";
  return (
    <section className="jd-empty" role="status">
      <h2>{text}</h2>
      {filtered && !home.ended && (
        <button
          className="jd-light"
          onClick={() =>
            select({ ...route, kind: undefined, gap: undefined, direction: undefined })
          }
        >
          {team ? "查看全部招募缺口" : "看综合推荐"}
        </button>
      )}
      <a className="jd-link" href={goBack(back, team ? "team" : schedule ? "schedule" : undefined)}>
        {back === "/events" ? "我的活动" : team ? "回到组队" : schedule ? "查看日程" : "回到活动"}
      </a>
    </section>
  );
}

function cards(page: Ready) {
  return page.feed.items.filter((item) => item.kind === "person" || enabled(page, item.kind));
}
function key(item: DiscoveryFeed["items"][number]) {
  return item.kind === "person"
    ? item.person.recommendation_id
    : item.kind + item.activity_id + item.target_id;
}

function Feed(props: Props) {
  const { page, refresh } = props;
  const { feed, route, team } = page;
  const items = cards(page);
  const filter = currentKind(page);
  const visible = items.filter((item) => !filter || filter === item.kind);
  return (
    <section className="jd-stream" aria-label="推荐内容">
      <Filters {...props} />
      {feed.paused && (
        <p role="status" className="jd-notice">
          暂时无法核对人物推荐设置。可以稍后刷新，或先看其他内容。
        </p>
      )}
      {visible.length === 0 && <Empty {...props} />}
      <ul className="jd-grid">
        {items.map((item) => (
          <li key={key(item)} hidden={!!filter && item.kind !== filter}>
            {item.kind === "person" ? (
              <PersonCard
                event={route.event}
                person={item.person}
                review={feed.ended}
                inTeam={!!team}
                refresh={refresh}
              />
            ) : (
              <ActivityCard card={item} page={page} />
            )}
          </li>
        ))}
      </ul>
      {visible.length > 2 && !feed.ended && (
        <button className="jd-light jd-again" onClick={refresh}>
          再换一批
        </button>
      )}
    </section>
  );
}

function DiscoveryView(props: Props) {
  const { page } = props;
  return (
    <main className="jd">
      <div className="jd-wrap">
        <nav className="jd-nav" aria-label="返回入口">
          <Back back={page.back} />
          {page.team && <a href={goBack(page.back, "team")}>查看队伍</a>}
        </nav>
        <div className="jd-layout">
          <div className="jd-rail">
            <Caption page={page} />
            <More {...props} />
          </div>
          <Feed {...props} />
        </div>
      </div>
    </main>
  );
}

export function DiscoveryScreen({ page, refresh, select }: ReturnType<typeof useDiscovery>) {
  if (page.state !== "ready") return <Status page={page} refresh={refresh} />;
  return <DiscoveryView page={page} select={select} refresh={refresh} />;
}

export function DiscoverPage() {
  return <DiscoveryScreen {...useDiscovery()} />;
}
