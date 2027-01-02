"use client";

import { Cloud, PropIcon } from "@jiaoji/web-kit/sky";
import { useState } from "react";
import { EventProfileScope } from "@jiaoji/web-kit/contacts";
import { ChevronLeft, Menu, RefreshCw, Search } from "lucide-react";
import { useDiscovery } from "./watch";
import { Back, Status, goBack, teamBack, skyFor } from "./entry";
import { type Desk, type DeckProps, useDeck } from "./deck";
import type { Ready } from "./load";
import { currentKind, Filters } from "./filters";
import { ActivityCard, enabled, upcomingSession } from "./activities";
import { ReceivedCandidate } from "./received";
import { Candidate, Undo, RequestStatus } from "./actions";
import { ReviewCard } from "./people";
import type { InboxSlot } from "./mail";
import { leavingCurrentCard } from "./hand";
import { Drawer } from "./drawer";
import { NeedManager } from "./editor";
import "./discover.css";
import "./cards.css";
import "./dialogs.css";
import "./deck.css";
import "./drawer.css";
import "./atmosphere.css";

function scene(page: Ready) {
  const { home, team } = page;
  const phase = home.phases.find((item) => item.id === home.current_phase);
  const early = home.poster.starts_at && Date.parse(home.as_of) < Date.parse(home.poster.starts_at);
  return team
    ? team.name + " · 还差 " + team.remaining + " 人"
    : early
      ? "活动开始前"
      : (phase?.label ?? "本场找人");
}

function MenuButton({ desk }: { desk: Desk }) {
  const { mail, showDrawer, drawer } = desk;
  const count = mail.items?.incoming.size;
  return (
    <button
      type="button"
      aria-label="筛选、设置和想认识我的人"
      aria-expanded={drawer}
      aria-haspopup="dialog"
      className="jd-round"
      onClick={() => {
        showDrawer(true);
        mail.refresh();
      }}
    >
      <Menu size={22} aria-hidden />
      {!!count && <span className="jd-count">{count}</span>}
    </button>
  );
}

function Top({ desk }: { desk: Desk }) {
  const { page, hand, talk, planet } = desk;
  const filter = currentKind(page);
  return (
    <header className="jd-top">
      <MenuButton desk={desk} />
      <div>
        <h1>{page.home.poster.title}</h1>
        <p>
          {page.team ? "从队伍找人" : "帮我找人"} · {scene(page)}
          {(!filter || filter === "person") && (hand.person || hand.arrival) && (
            <span>
              {" "}
              · {hand.total - hand.remaining + 1} / {hand.total}
            </span>
          )}
        </p>
      </div>
      {talk ? (
        <button
          type="button"
          aria-label="搜索想找的人"
          className="jd-round"
          title="去星球找人"
          onClick={() => planet()}
        >
          <Search size={22} />
          <PropIcon name="search" />
        </button>
      ) : (
        <span />
      )}
    </header>
  );
}

function emptyMessage(ended: boolean, filtered: boolean) {
  if (ended) return "暂时没有可以回看的内容";
  return filtered ? "这个方向暂时没有合适的结果" : "暂时没有合适的推荐";
}

function Empty({ page, select }: DeckProps) {
  const { route, team, back, home } = page;
  const filtered =
    !!currentKind(page) ||
    !!route.direction ||
    route.gap !== undefined ||
    route.checkedIn ||
    route.unteamed;
  const schedule = upcomingSession(page);
  return (
    <section className="jd-empty" role="status">
      <Cloud pose="find" className="sky-float" />
      <h2>{emptyMessage(home.ended, !!filtered)}</h2>
      {filtered && !home.ended && (
        <button
          className="jd-light"
          onClick={() =>
            select({
              ...route,
              kind: undefined,
              gap: undefined,
              direction: undefined,
              checkedIn: undefined,
              unteamed: undefined,
            })
          }
        >
          {team ? "查看全部招募缺口" : "看综合推荐"}
        </button>
      )}
      <a className="jd-link" href={team ? teamBack(page) : goBack(back, schedule)}>
        {back === "/events" ? "我的活动" : team ? "回到组队" : schedule ? "查看日程" : "回到活动"}
      </a>
    </section>
  );
}

function Board(props: DeckProps) {
  const { page, refresh } = props;
  const filter = currentKind(page);
  const rows = page.feed.items.filter(
    (row) =>
      (!filter || filter === row.kind) &&
      (row.kind === "person" ? page.home.ended : enabled(page, row.kind, row.activity_id)),
  );
  if (!rows.length) return <Empty {...props} />;
  return (
    <ul className="jd-grid">
      {rows.map((row) =>
        row.kind === "person" ? (
          <li key={row.person.recommendation_id}>
            <ReviewCard
              source={{ event: page.route.event, person: row.person, returning: page.returning }}
              refresh={refresh}
            />
          </li>
        ) : (
          <li key={row.kind + row.activity_id + row.target_id}>
            <ActivityCard card={row} page={page} />
          </li>
        ),
      )}
    </ul>
  );
}

function PastNeeds({ page, refresh }: DeckProps) {
  const [open, setOpen] = useState(false);
  const { needs, route } = page;
  if (!needs)
    return (
      <button className="jd-light" onClick={refresh}>
        需要读取失败，点此重试
      </button>
    );
  return (
    <>
      <button className="jd-light" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        我需要 · 仅自己回看
      </button>
      {open && (
        <NeedManager
          event={route.event}
          needs={{ ...needs, writable: false }}
          refresh={refresh}
          dismiss={() => setOpen(false)}
          saved={refresh}
        />
      )}
    </>
  );
}

function Archive(props: DeckProps) {
  return (
    <main className="jd" style={skyFor(props.page.home)}>
      <div className="jd-wrap">
        <nav className="jd-nav" aria-label="返回入口">
          <Back back={props.page.back} />
        </nav>
        <div className="jd-layout">
          <header className="jd-caption">
            <div>{props.page.home.poster.title}</div>
            <h1>本场回顾</h1>
            <p>只回看仍有权查看的内容，不能发起新的申请。</p>
            <PastNeeds {...props} />
          </header>
          <div className="jd-stream">
            <Filters {...props} />
            <Board {...props} />
          </div>
        </div>
      </div>
    </main>
  );
}

function hasActivity(page: Ready) {
  return page.feed.items.some(
    (row) => row.kind !== "person" && enabled(page, row.kind, row.activity_id),
  );
}

function Finish({ desk }: { desk: Desk }) {
  const { talk, planet, refresh, page, people } = desk;
  const done = people.length > 0 || desk.hand.state.seen.length > 0;
  return (
    <div className="jd-finish">
      <RequestStatus mail={desk.mail} />
      {done ? (
        <div>
          <Cloud pose="cheer" className="sky-float" />
          <h2>这一批看完了</h2>
        </div>
      ) : (
        <Empty {...desk} />
      )}
      {talk && (
        <>
          <p>想找特定的人，可以直接告诉我</p>
          <button className="jd-primary" onClick={() => planet()}>
            <Search size={17} />
            去星球找人
          </button>
        </>
      )}
      <div className="jd-act">
        {done && <Undo desk={desk} />}
        <button className="jd-light" onClick={refresh}>
          <RefreshCw size={15} />
          再换一批
        </button>
      </div>
      {!page.team && hasActivity(page) && (
        <button className="jd-link" onClick={() => desk.showDrawer(true)}>
          看本场其他推荐
        </button>
      )}
    </div>
  );
}

function Stage({ desk }: { desk: Desk }) {
  const { page, hand, people } = desk;
  const filter = currentKind(page);
  if (hand.arrival)
    return <ReceivedCandidate key={hand.arrival.grantId} arrival={hand.arrival} desk={desk} />;
  if (
    (filter && filter !== "person") ||
    (!filter && !people.length && !hand.state.seen.length && hasActivity(page))
  )
    return (
      <div className="jd-boards">
        <Board {...desk} />
        <button className="jd-light" onClick={() => desk.showDrawer(true)}>
          切换推荐
        </button>
      </div>
    );
  if (!hand.person) return <Finish desk={desk} />;
  return <Candidate desk={desk} person={hand.person} key={hand.person.recommendation_id} />;
}

function DiscoveryView(props: DeckProps) {
  const desk = useDeck(props);
  const { page, drawer, requests, hand } = desk;
  return (
    <main className="jd jd-live" style={skyFor(page.home)}>
      <div className="jd-space">
        <Top desk={desk} />
        <section
          className="jd-table"
          data-leaving={leavingCurrentCard(hand, requests.leaving) ? "" : undefined}
          aria-label="推荐内容"
        >
          <Stage desk={desk} />
        </section>
        <footer className="jd-return">
          <a href={page.team ? teamBack(page) : page.back}>
            <ChevronLeft size={16} />
            {page.back === "/events" ? "我的活动" : page.team ? "返回组队" : "返回活动"}
          </a>
          <button onClick={() => desk.showDrawer(true)}>筛选和设置</button>
        </footer>
        {(hand.note || page.feed.paused) && (
          <p role="status" className="jd-message">
            {hand.note || "暂时无法核对人物推荐设置，请稍后刷新。"}
            {hand.note && (
              <button type="button" onClick={() => hand.notify("")}>
                知道了
              </button>
            )}
          </p>
        )}
        {drawer && <Drawer desk={desk} />}
        {requests.overlay}
        {desk.departure}
      </div>
    </main>
  );
}

type Screen = ReturnType<typeof useDiscovery> & InboxSlot;

function DiscoveryContent({ page, ...props }: Screen) {
  if (page.state !== "ready") return <Status page={page} refresh={props.refresh} />;
  if (page.home.ended) return <Archive {...props} page={page} />;
  return (
    <DiscoveryView
      {...props}
      page={page}
      key={[page.route.event, page.reader, page.deliveredAt].join(":")}
    />
  );
}

export function DiscoveryScreen(props: Screen) {
  const { page } = props;
  const active = page.state === "ready" && !page.home.ended;
  const batch = active
    ? (page.batchKey ?? page.feed)
    : page.state === "loading"
      ? "loading"
      : "unavailable";
  return (
    <EventProfileScope batch={batch} viewer={active ? page.reader : undefined}>
      <DiscoveryContent {...props} />
    </EventProfileScope>
  );
}

export function DiscoverPage(props: InboxSlot) {
  return <DiscoveryScreen {...useDiscovery()} {...props} />;
}
