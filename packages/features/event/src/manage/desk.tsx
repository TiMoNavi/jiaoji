import { useEffect, useMemo, useRef, useState } from "react";
import { CloudState, phaseProp, PropIcon, SkyImage } from "@jiaoji/web-kit/sky";
import type { Workspace } from "../manage";
import { Entries } from "./entries";
import { endedStepHint, Timeline } from "./timeline";
import { PhaseDialog } from "./timeline-now";
import { Sections } from "./sections";
import { Group, Item, Detail } from "./ui";
import { captions } from "./timeline-options";
import { liveSteps } from "./overview-model";
import { timeField } from "./timeline-model";
import { spanText } from "./timeline-rows";
import { recentChanges, type Change, type Summary } from "./recent";
import "./desk.css";

function useRecent({ event, live }: Workspace) {
  const { member_count, pending_count } = event;
  const previous = useRef<Summary[]>([]);
  const [entries, show] = useState<Change[]>([]);
  const boards = useMemo(
    () => captions(live.boards, (item) => item.title).filter((item) => item.open),
    [live.boards],
  );
  const rows = useMemo(
    () => [
      ...boards,
      { id: "members", caption: "已入场", detail: member_count + " 人" },
      { id: "pending", caption: "待审申请", detail: pending_count + " 份" },
    ],
    [boards, member_count, pending_count],
  );
  useEffect(() => {
    const before = previous.current;
    previous.current = rows;
    const time = new Date().toLocaleTimeString("zh-CN", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    show((current) => recentChanges(before, rows, current, time));
  }, [rows]);
  const visible = entries.flatMap((entry) => {
    const item = rows.find((row) => row.id === entry.id);
    return item ? [{ ...entry, caption: item.caption, detail: item.detail }] : [];
  });
  return { boards, recent: visible.map((item) => item.id), visible };
}

function Feed({ visible }: ReturnType<typeof useRecent>) {
  if (!visible.length) return null;
  return (
    <ul className="desk-feed" aria-label="最近更新">
      {visible.map(({ id, caption, detail, time }) => (
        <li key={id}>
          <time>{time}</time>
          <span>
            {caption} · {detail}
          </span>
        </li>
      ))}
    </ul>
  );
}

function StepRead({ timeline }: Workspace) {
  if (timeline.error)
    return (
      <CloudState compact role="alert">
        {timeline.error}{" "}
        <button className="ap-link" onClick={timeline.load}>
          重试
        </button>
      </CloudState>
    );
  return timeline.data ? null : (
    <CloudState compact role="status">
      正在读取步骤…
    </CloudState>
  );
}
function stepHint({ stage, event, ended, timeline }: Workspace) {
  if (ended) return endedStepHint(event.info, timeline.data);
  if (event.info.time_pending) return "时间待定";
  if (timeline.data?.legacy) return "升级后可切换";
  if (timeline.data?.manual_phase) return "已手动指定";
  return stage === "进行中" ? "按现场进度切换" : "开始后可以切换";
}

function CurrentSteps(state: Workspace) {
  const { timeline, ended, event } = state;
  const { data: plan, notice } = timeline;
  const [target, choose] = useState<string | null>();

  const changeable =
    event.status === "published" && !event.info.time_pending && !ended && !plan?.legacy;
  const hint = stepHint(state);
  return (
    <div className="console-column console-step-plan">
      <Group prop="map" title={ended ? "原定安排" : "当天怎么走"} hint={hint} id="event-timeline">
        <StepRead {...state} />
        {plan && <Steps state={state} plan={plan} choose={changeable ? choose : undefined} />}
      </Group>
      {notice && (
        <p role="status" className="ap-ok">
          {notice}
        </p>
      )}
      <div className="console-step-tools">
        <a className="ap-link" href="#event-steps">
          {ended ? "查看步骤详情" : plan?.legacy ? "查看原步骤和升级预览" : "编辑活动步骤"}
        </a>
        {changeable && plan && (
          <details>
            <summary>手动切换</summary>
            <div className="org-row">
              <StepControls plan={plan} choose={choose} />
            </div>
          </details>
        )}
      </div>
      {target !== undefined && (
        <PhaseDialog state={state} target={target} close={() => choose(undefined)} />
      )}
    </div>
  );
}

type StepProps = {
  state: Workspace;
  plan: NonNullable<Workspace["timeline"]["data"]>;
  choose?: (value: string) => void;
};
function StepControls({
  plan,
  choose,
}: Pick<StepProps, "plan"> & { choose: (value: string | null) => void }) {
  const timed = plan.phases.some((step) => step.starts_at || step.until);
  const steps = captions(plan.phases, (step) => step.label);
  const current = steps.find((step) => step.id === plan.current_phase);
  return (
    <>
      <select
        className="ap-select"
        aria-label="指定活动步骤"
        value=""
        onChange={(e) => choose(e.target.value)}
      >
        <option value="" disabled>
          指定步骤
        </option>
        {steps.map((step) => (
          <option value={step.id} key={step.id} disabled={step.id === plan.current_phase}>
            {step.caption}
            {step.id === plan.current_phase ? "（现在）" : ""}
          </option>
        ))}
      </select>
      {timed && plan.manual_phase && (
        <button type="button" className="ap-link" onClick={() => choose(null)}>
          恢复自动
        </button>
      )}
      {timed && !plan.manual_phase && current && (
        <button type="button" className="ap-link" onClick={() => choose(current.id)}>
          停在当前步骤
        </button>
      )}
    </>
  );
}

function StepArt({
  plan,
  index,
  step,
}: Pick<StepProps, "plan"> & { index: number; step: StepProps["plan"]["phases"][number] }) {
  const current = plan.phases.findIndex((item) => item.id === plan.current_phase);
  const future = current >= 0 && plan.phases.findIndex((item) => item.id === step.id) > current;
  return (
    <span className="console-step-art">
      <SkyImage name={future ? "isle-dim" : "isle-base"} />
      <PropIcon name={phaseProp(plan.template_id, step)} />
      <span>{index + 1}</span>
    </span>
  );
}

function Steps({ state, plan, choose }: StepProps) {
  const today = liveSteps(plan);
  const steps = today.length ? today : captions(plan.phases, (item) => item.label);
  const showNow =
    !state.ended && !state.event.info.time_pending && state.event.status === "published";
  return (
    <ol className="console-flow">
      {steps.map((step, index) => {
        const current = showNow && step.id === plan.current_phase;
        const span = spanText(
          timeField(step.starts_at, plan.time_zone),
          timeField(step.until, plan.time_zone),
        );
        return (
          <li key={step.id} aria-current={current ? "step" : undefined}>
            <StepArt plan={plan} index={index} step={step} />
            <div>
              <b>{step.caption}</b>
              {(step.starts_at || step.until) && <small>{span}</small>}
            </div>
            {current ? (
              <small>{plan.in_gap ? "自由交流" : "现在"}</small>
            ) : (
              choose &&
              state.stage === "进行中" && (
                <button type="button" className="ap-link" onClick={() => choose(step.id)}>
                  切到这里
                </button>
              )
            )}
          </li>
        );
      })}
    </ol>
  );
}

function Boards({ event, ActivityManager, live, setup, timeline }: Workspace) {
  const { activity, event: settings, enrollment } = live.versions;
  return (
    <ActivityManager
      eventId={event.id}
      event={event}
      schedule={timeline.data}
      issues={setup.data?.issues}
      onChange={setup.refresh}
      revision={activity + settings + enrollment}
      enrollment={enrollment}
      onSummary={live.summary}
    />
  );
}

function RoomLinks(state: Workspace) {
  const { ended, setup } = state;
  return (
    <>
      {setup.error && (
        <CloudState compact role="alert">
          {setup.error}{" "}
          <button className="ap-link" onClick={setup.load}>
            重新读取现场设置
          </button>
        </CloudState>
      )}
      {!ended && (
        <div className="console-rows">
          <Item label="主页入口" value="入口排序、画像和找人" href="#event-entries" action="设置" />
          <Item label="广场与相册" value="开放范围和发帖权限" href="#event-content" action="设置" />
        </div>
      )}
    </>
  );
}

function RoomDetail(state: Workspace) {
  const { event, ended, timeline, route, setup } = state;
  const panel = route.anchor;
  useEffect(() => () => timeline.edit(false), [timeline.edit]);
  if (panel === "steps")
    return <Timeline event={event} ended={ended} state={timeline} setup={setup.data} />;
  if (panel === "content") return <Sections {...state} />;
  if (!setup.data)
    return (
      <CloudState role="status">
        {setup.error || "正在读取主页入口…"}
        {setup.error && (
          <button type="button" className="ap-link" onClick={setup.load}>
            重新读取
          </button>
        )}
      </CloudState>
    );
  return <Entries {...state} activities={setup.data.activities} />;
}

export function ControlDesk(state: Workspace) {
  const { event, route, ended } = state;
  const history = useRecent(state);
  if (event.status === "cancelled")
    return (
      <CloudState>
        活动已取消，现场已关闭。
        <a className="ap-link" href="#event-report">
          查看数据与导出
        </a>
      </CloudState>
    );
  if (route.anchor === "steps" || (!ended && ["entries", "content"].includes(route.anchor)))
    return (
      <Detail tab={route.returnTab ?? "live"}>
        <RoomDetail {...state} />
      </Detail>
    );
  return (
    <div className="console-room">
      <div className="console-column">
        <CurrentSteps {...state} />
        <Feed {...history} />
      </div>
      <div className="console-column">
        <Boards {...state} />
        <RoomLinks {...state} />
      </div>
    </div>
  );
}
