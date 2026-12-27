"use client";
import type { ActivityKind, ActivityView } from "@jiaoji/schema";
import { loginUrl } from "@jiaoji/api-client";
import { useEffect, useState, useRef, type ReactNode } from "react";
import { useActivities } from "./activity-api";
import { availableActivities } from "./activity-state";
import { activityLink, selectionFor } from "./activity-link";
import { ContestBlock } from "./activity-contest";
import { LotteryBlock, TasksBlock } from "./activity-play";
import { BoardBlock, TeamBlock } from "./activity-teams";
import { ScheduleBlock, CheckinBlock } from "./activity-schedule";
import type { MemberContext } from "./activity-types";
import "./activity-member.css";
import "./activity-member-cards.css";

type PanelProps = {
  eventId: string;
  code: string;
  kind?: ActivityKind;
  preferredId?: string;
  endsAt?: string | null;
  ended?: boolean;
  exitOnly?: boolean;
  timeZone?: string;
};
type Loaded = ReturnType<typeof useActivities>;

function Feedback({ data, code }: { data: Loaded; code: string }) {
  if (!data.error)
    return (
      <p className="ac-loading" role="status">
        正在读取现场安排…
      </p>
    );
  return (
    <div role="alert" className="ac-error ac-actions">
      <span>{data.error}</span>
      {data.login ? (
        <a className="ac-link" href={loginUrl("/e/" + code + window.location.hash)}>
          重新登录
        </a>
      ) : (
        <button type="button" className="ac-link" onClick={() => void data.load()}>
          重新加载
        </button>
      )}
    </div>
  );
}
function milestones(activity: ActivityView) {
  const { config } = activity;
  if (activity.kind === "schedule")
    return activity.config.items.flatMap((item) => [
      Date.parse(item.starts_at),
      item.ends_at ? Date.parse(item.ends_at) : Date.parse(item.starts_at) + 3_600_000,
    ]);
  const opens = "opens_at" in config && config.opens_at,
    closes = "closes_at" in config && config.closes_at;
  return [opens ? Date.parse(opens) : 0, closes ? Date.parse(closes) : 0];
}

/** 不等轮询到点，及时切换日程和按钮。操作权限始终由服务端复核。 */
function useClock(items: ActivityView[] | null, endsAt?: string | null) {
  const [now, setNow] = useState(Date.now);
  const end = endsAt ? Date.parse(endsAt) : Infinity;
  useEffect(() => {
    const times = [end, ...(items ?? []).flatMap(milestones)];
    const next = Math.min(...times.filter((time) => time > now));
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.min(86400000, Math.max(next - Date.now(), 0) + 1),
    );
    return () => clearTimeout(timer);
  }, [items, end, now]);
  return end <= now;
}
export function ActivityPanel(props: PanelProps) {
  const { eventId, code, timeZone = "Asia/Shanghai", ended } = props;
  const data = useActivities(eventId, 30_000);
  const reached = useClock(data.items, props.endsAt);
  if (!data.items)
    return (
      <div className="ac-member">
        <Feedback data={data} code={code} />
      </div>
    );
  const context = {
    eventId,
    code,
    timeZone,
    ended: !!ended || reached,
    items: data.items,
    participant: data.participant,
    onsite: data.onsite,
    organizer: data.role === "organizer",
    onChange: data.load,
  };
  return (
    <div className="ac-member">
      {data.error && <Feedback data={data} code={code} />}
      <ActivityPicker
        key={[eventId, props.kind, props.preferredId].join("/")}
        context={context}
        preferred={props.preferredId}
        kind={props.kind}
        exitOnly={props.exitOnly}
      />
    </div>
  );
}

type PickerProps = {
  context: MemberContext;
  kind?: ActivityKind;
  preferred?: string;
  exitOnly?: boolean;
};

function usePicker({ context, kind, preferred, exitOnly }: PickerProps) {
  const [link, setLink] = useState(() =>
    activityLink(context.eventId, kind, typeof window === "undefined" ? undefined : location),
  );
  const [picked, select] = useState(link.activity ?? preferred);
  const options = availableActivities(
    context.items,
    kind,
    exitOnly ? preferred : link.activity,
    exitOnly,
  );
  const selected = selectionFor(options, picked, context.ended, link.notice);
  function change(id: string) {
    if (link.notice) {
      // 如果处理申请的过程中离开或切换了板块，旧请求不能改写新页面的地址。
      if (link.source !== location.href) return;
      const url = new URL(location.href);
      for (const key of ["notice", "notice_event", "notice_version", "target"])
        url.searchParams.delete(key);
      url.searchParams.set("activity", id);
      history.replaceState(history.state, "", url);
    }
    setLink({});
    select(id);
  }
  return { link, options, selected, change };
}

function ActivityPicker(props: PickerProps) {
  const { link, options, selected, change } = usePicker(props);
  if (!selected)
    return (
      <p className="ac-empty" role="status">
        {link.notice === undefined
          ? "这里暂未开放，请返回活动主页查看其他安排。"
          : props.kind === "schedule"
            ? "原日程已变更或暂不可见，请返回活动主页查看最新安排。"
            : "原申请已处理、已撤回或暂不可见，请返回活动主页查看最新进展。"}
      </p>
    );
  return (
    <>
      <Switcher options={options} selected={selected} change={change} />
      {link.activity && link.activity !== selected.id && (
        <p className="ac-warning" role="status">
          原板块已关闭，当前显示其他开放板块。
        </p>
      )}
      <Located key={selected.id} target={link.activity === selected.id ? link.target : undefined}>
        {renderActivity(selected, props.context, link.notice?.target_id, () => change(selected.id))}
      </Located>
    </>
  );
}

function Located({ target, children }: { target?: string; children: ReactNode }) {
  const root = useRef<HTMLElement>(null);
  const [missing, mark] = useState(false);
  useEffect(() => {
    if (!target || !root.current) return;
    const matches = Array.from(root.current.querySelectorAll<HTMLElement>("[data-ac-target]"));
    const match = matches.find((node) => node.dataset.acTarget === target);
    mark(!match);
    if (match) {
      match.focus({ preventScroll: true });
      match.scrollIntoView({ block: "center" });
    }
  }, [target]);
  return (
    <section className="ac-stack" ref={root}>
      {missing && (
        <p role="status" className="ac-warning">
          原内容暂不可见，请查看当前列表。
        </p>
      )}
      {children}
    </section>
  );
}
function renderActivity(
  activity: ActivityView,
  context: MemberContext,
  applicationId?: string,
  onHandled?: () => void,
) {
  switch (activity.kind) {
    case "schedule":
      return <ScheduleBlock activity={activity} {...context} />;
    case "checkin":
      return <CheckinBlock activity={activity} {...context} />;
    case "team":
      return (
        <TeamBlock
          activity={activity}
          applicationId={applicationId}
          onHandled={onHandled}
          {...context}
        />
      );
    case "board":
      return <BoardBlock activity={activity} {...context} />;
    case "contest":
      return <ContestBlock activity={activity} {...context} />;
    case "tasks":
      return <TasksBlock activity={activity} {...context} />;
    case "lottery":
      return <LotteryBlock activity={activity} {...context} />;
  }
}

function optionTitle(item: ActivityView) {
  if (item.kind !== "checkin" || !item.data.session_label) return item.title;
  const label = item.data.session_label;
  if (item.title === "签到") return label;
  return item.links.sessions ? label + " · " + item.title : item.title + " · " + label;
}

function Switcher({
  options,
  selected,
  change,
}: {
  options: ActivityView[];
  selected: ActivityView;
  change: (id: string) => void;
}) {
  if (options.length < 2) return null;
  return (
    <label className="ac-picker">
      切换板块
      <select
        value={selected.id}
        onChange={(e) => {
          change(e.target.value);
        }}
      >
        {options.map((item, index) => (
          <option key={item.id} value={item.id}>
            {index + 1} · {optionTitle(item)}
          </option>
        ))}
      </select>
    </label>
  );
}
