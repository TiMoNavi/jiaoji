"use client";

import type { MemberHome, NotificationItem, NotificationKind } from "@jiaoji/schema";
import { blockProp, CloudState, PropIcon } from "@jiaoji/web-kit/sky";
import { useEffect, useRef } from "react";
import { useNews, type NewsProps, type NewsState } from "./state";
import { noticeFor } from "../entries";
import "./news.css";

const hints: Partial<Record<NotificationKind, string>> = {
  approval: "查看本场报名信息",
  event_change: "查看最新的时间和地点",
  event_cancelled: "查看取消说明",
  waitlist_promoted: "查看我的报名",
  announcement: "查看主办方发布的公告",
  phase: "看看本场活动接下来的安排",
  activity_update: "查看这次开放的内容",
  introduction: "去收件箱看看谁想认识你",
  introduction_result: "去收件箱查看进展",
  report_result: "查看主办方的处理结果",
  export_ending: "查看本场数据和导出选项",
  export_week: "查看本场数据和导出选项",
  export_day: "查看本场数据和导出选项",
};

interface ListProps {
  home: MemberHome;
  state: NewsState;
  expanded: boolean;
}

function timestamp(home: MemberHome, date: string, expanded: boolean) {
  const calendar = new Intl.DateTimeFormat("zh-CN", {
    timeZone: home.time_zone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  });
  function parts(value: string) {
    return Object.fromEntries(
      calendar.formatToParts(new Date(value)).map(({ type, value }) => [type, value]),
    );
  }
  const today = parts(home.as_of);
  const { year, month, day, hour, minute } = parts(date);
  const time = `${hour}:${minute}`;
  const short = `${month} 月 ${day} 日`;
  const full = `${year} 年 ${short} ${time}`;
  if (today.year === year && today.month === month && today.day === day)
    return { label: time, full };
  const label = today.year === year ? short : `${year} 年 ${short}`;
  return { label: expanded ? `${label} ${time}` : label, full };
}

interface RowProps extends ListProps {
  item: NotificationItem;
}

function NotificationButton({ item, home, expanded, state }: RowProps) {
  const { label, full } = timestamp(home, item.occurred_at, expanded);
  const title = item.kind ? item.title : "活动权限已变更，请联系主办方。";
  const notice = item.kind && noticeFor(item.kind);
  return (
    <button
      type="button"
      className="mh-news-item"
      disabled={state.busy || !item.kind}
      aria-label={`${item.read_at ? "已读" : "未读"}，${title}，${full}`}
      onClick={() => state.act({ item, mode: "open" })}
    >
      <PropIcon name={notice ? blockProp(notice.destination) : "bell"} />
      <b>
        {!item.read_at && <span className="mh-news-unread" />}
        {title}
      </b>
      <time dateTime={item.occurred_at} title={full}>
        {label}
      </time>
      {item.kind && <span>{notice?.hint ?? hints[item.kind] ?? "查看活动详情"}</span>}
    </button>
  );
}

function NotificationRow(props: RowProps) {
  const { item, state, expanded } = props;
  return (
    <li>
      <NotificationButton {...props} />
      {expanded && !item.read_at && (
        <button
          className="mh-news-mark"
          type="button"
          disabled={state.busy}
          aria-label={`标为已读，${item.kind ? item.title : "活动权限已变更"}`}
          onClick={() => state.act({ item, mode: "read" })}
        >
          标为已读
        </button>
      )}
      {state.notice?.id === item.id && (
        <p role="status" className="mh-news-note">
          {state.notice.message}
        </p>
      )}
    </li>
  );
}

function Pager({ state }: Pick<ListProps, "state">) {
  if (!state.previous && !state.next) return null;
  return (
    <nav className="mh-news-pager" aria-label="通知翻页">
      <button type="button" disabled={!state.previous || state.busy} onClick={state.previous}>
        上一页
      </button>
      <span role="status">第 {state.pageNumber} 页</span>
      <button type="button" disabled={!state.next || state.busy} onClick={state.next}>
        下一页
      </button>
    </nav>
  );
}

function NotificationList(props: ListProps) {
  const { expanded, state } = props;
  const { summary, error, busy, retry } = state;
  if (error || summary === null) {
    return (
      <CloudState compact className="mh-news-error" role="alert">
        <span>{error || "暂时无法读取本场通知。"}</span>
        <button type="button" disabled={busy} onClick={retry}>
          重试
        </button>
      </CloudState>
    );
  }
  if (!summary)
    return (
      <CloudState compact pose="find" role="status" className="mh-news-status">
        正在读取通知…
      </CloudState>
    );
  const items = expanded ? summary.items : summary.items.slice(0, 2);
  return (
    <>
      {expanded && <CenterBar state={state} unread={summary.unread_count} />}
      {!items.length && (
        <CloudState compact className="mh-news-status">
          本场暂无通知
        </CloudState>
      )}
      <ul className="mh-news-list">
        {items.map((item) => (
          <NotificationRow key={item.id} item={item} {...props} />
        ))}
      </ul>
      <Pager state={state} />
    </>
  );
}

function CenterBar({ state, unread }: { state: NewsState; unread: number }) {
  return (
    <div className="mh-news-head">
      <span role="status">
        {state.busy ? "正在更新…" : unread ? `${unread} 条未读` : "全部已读"}
      </span>
      {unread > 0 && (
        <button type="button" disabled={state.busy} onClick={() => state.act("all")}>
          全部标为已读
        </button>
      )}
    </div>
  );
}

function Recent(props: NewsProps) {
  const state = useNews(props, false);
  return (
    <section className="mh-card mh-news" aria-label="通知" aria-busy={state.busy}>
      <div className="mh-news-head">
        <h2>通知</h2>
        <button
          type="button"
          aria-label="全部通知"
          disabled={state.busy}
          onClick={() => props.open("news")}
        >
          全部
        </button>
      </div>
      <NotificationList home={props.home} state={state} expanded={false} />
    </section>
  );
}

function History(props: NewsProps) {
  const state = useNews(props, true);
  const header = useRef<HTMLDivElement>(null);
  const previous = useRef(state.pageNumber);
  useEffect(() => {
    if (previous.current === state.pageNumber) return;
    previous.current = state.pageNumber;
    header.current?.focus();
  }, [state.pageNumber]);
  return (
    <div ref={header} tabIndex={-1} className="mh-news mh-news-center" aria-busy={state.busy}>
      <NotificationList home={props.home} state={state} expanded />
    </div>
  );
}

function session(home: MemberHome) {
  return [home.event_id, home.phase_version, home.notifications === null].join(":");
}

export function HomeNews(props: NewsProps) {
  return <Recent key={session(props.home)} {...props} />;
}

export function NotificationCenter(props: NewsProps) {
  return <History key={session(props.home)} {...props} />;
}
