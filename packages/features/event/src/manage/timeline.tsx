import type { OwnedEvent, PhaseSchedule } from "@jiaoji/schema";
import { useEffect, useRef, useState } from "react";
import { useResource } from "./resources";
import { editable, timeField } from "./timeline-model";
import { TimelineEditor } from "./timeline-editor";
import { spanText } from "./timeline-rows";
import { SwitchPhase } from "./timeline-now";
import { entryChoices } from "./entries-model";
import type { Setup } from "./overview-model";
import "./timeline.css";

function Preview({ plan }: { plan: PhaseSchedule }) {
  return (
    <ol className="org-timeline">
      {plan.phases.map((period, index) => {
        const now = period.id === plan.current_phase;
        return (
          <li key={period.id} aria-current={now ? "step" : undefined}>
            <span>{now ? "当前" : String(index + 1).padStart(2, "0")}</span>
            <b>{period.label}</b>
            <small>
              {spanText(
                timeField(period.starts_at, plan.time_zone),
                timeField(period.until, plan.time_zone),
              )}
            </small>
            <p>{period.guide?.headline || period.goal}</p>
            {period.guide && period.guide.steps.length > 0 && (
              <details>
                <summary>查看 {period.guide.steps.length} 个小步</summary>
                <ol>
                  {period.guide.steps.map((step, i) => (
                    <li key={i}>{step.label}</li>
                  ))}
                </ol>
              </details>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function mode(plan: PhaseSchedule, published: boolean, ended: boolean) {
  if (ended) return "活动已结束，保留时间线供回顾";
  if (plan.legacy) return "原时段保留中，升级后可以切换";
  if (!published) return "草稿预览，发布后可手动切换";
  if (plan.in_gap) return "自由交流，下一段将自动开始";
  if (!plan.phases.some((step) => step.starts_at || step.until)) return "由你手动推进";
  if (plan.manual_phase) return "手动指定，恢复自动前会保留这一步";
  const next = timeField(plan.next_at ?? undefined, plan.time_zone)
    .slice(5)
    .replace("T", " ");
  return next ? "自动切换 · 下次更新 " + next : "自动切换";
}

export function useTimeline(event: OwnedEvent) {
  const state = useResource<PhaseSchedule>("/events/" + event.id + "/phases");
  const [editing, edit] = useState(false);
  const [notice, announce] = useState("");
  const { data: plan, refresh, replace } = state;
  const next = plan?.next_at;
  const manual = useRef(!!event.info.untimed);
  useEffect(() => {
    if (manual.current === !!event.info.untimed) return;
    manual.current = !!event.info.untimed;
    void refresh();
  }, [event.info.untimed, refresh]);
  useEffect(() => {
    if (!next || editing) return;
    const delay = Math.min(2_147_000_000, Math.max(1000, Date.parse(next) - Date.now() + 300));
    const timer = window.setTimeout(() => void refresh(), delay);
    return () => clearTimeout(timer);
  }, [next, refresh, editing, plan]);
  const saved = (result: PhaseSchedule) => {
    edit(false);
    replace(result);
    announce("时间线已保存。");
    window.requestAnimationFrame(() => {
      const panel = document.getElementById("event-timeline");
      panel?.focus({ preventScroll: true });
      panel?.scrollIntoView({ block: "start", behavior: "instant" });
    });
  };
  return { ...state, editing, edit, notice, announce, saved };
}

type NowProps = { event: OwnedEvent; state: ReturnType<typeof useTimeline>; compact?: boolean };
type ToolProps = NowProps & { ended: boolean; setup?: Setup; hideNow?: boolean };

export function TimelineNow({ event, state, compact }: NowProps) {
  const plan = state.data;
  if (!plan || event.status !== "published" || plan.legacy || plan.ended) return null;
  return (
    <SwitchPhase
      key={plan.revision}
      compact={compact}
      plan={plan}
      count={event.member_count}
      disabled={state.editing || !!state.loading}
      onChange={(next, message) => {
        state.replace(next);
        state.announce(message);
      }}
    />
  );
}

function TimelineTools({ state, event, ended, setup }: ToolProps) {
  const { data: plan, editing, edit, announce, saved } = state;
  if (!plan) return null;
  if (ended) return <Preview plan={plan} />;
  const { info } = event;
  const timed = info.starts_at && info.ends_at;
  if (!editing && (!editable(plan) || (!info.untimed && !timed)))
    return (
      <>
        <Preview plan={plan} />
        <a href="#event-edit">请补齐活动起止时间，或勾选不设时间</a>
      </>
    );
  if (plan.legacy && !editing)
    return (
      <>
        <Preview plan={plan} />
        <button type="button" className="ap-link" onClick={() => edit(true)}>
          预览升级后的步骤
        </button>
      </>
    );
  return (
    <TimelineEditor
      plan={plan}
      info={info}
      count={event.member_count}
      entries={entryChoices(event.settings, setup?.activities ?? [])}
      onEdit={(value) => {
        announce("");
        edit(value);
      }}
      onSave={saved}
    />
  );
}

export function Timeline(props: ToolProps) {
  const { state, event, hideNow } = props;
  const { data: plan } = state;
  const ended = props.ended || !!plan?.ended;
  return (
    <section id="event-timeline" className="ap-card org-stack" tabIndex={-1}>
      <div className="org-heading">
        <h2>活动步骤{plan && <small> · {plan.phases.length} 步</small>}</h2>
        <button
          type="button"
          className="ap-link"
          disabled={state.loading || state.editing}
          onClick={() => void state.load()}
        >
          {state.loading ? "正在读取…" : state.error ? "重试" : "刷新时段"}
        </button>
      </div>
      {state.error && (
        <p role="alert" className="ev-error">
          {state.error}
        </p>
      )}
      {state.notice && !state.error && (
        <p className="ap-ok" role="status">
          {state.notice}
        </p>
      )}
      {plan && <small>{mode(plan, event.status === "published", ended)}</small>}
      {!hideNow && !ended && <TimelineNow event={event} state={state} />}
      <TimelineTools {...props} ended={ended} />
    </section>
  );
}
