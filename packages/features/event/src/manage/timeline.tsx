import type { EventPhase, OwnedEvent, PhaseSchedule } from "@jiaoji/schema";
import { useEffect, useState } from "react";
import { useCommand, useResource } from "./resources";
import { editable, timeField } from "./timeline-model";
import { TimelineEditor } from "./timeline-editor";

type TimelineProps = { event: OwnedEvent; ended: boolean };

function interval(period: EventPhase, zone: string) {
  const start = timeField(period.starts_at, zone).replace("T", " ").slice(5);
  const end = timeField(period.until, zone).replace("T", " ").slice(5);
  if (start && end)
    return start + " – " + (start.slice(0, 5) === end.slice(0, 5) ? end.slice(6) : end);
  return start ? start + " 起" : end ? "至 " + end : "未设置时间";
}

function Preview({ plan, ended }: { plan: PhaseSchedule; ended: boolean }) {
  return (
    <ol className="org-timeline">
      {plan.phases.map((period, index) => {
        const now = ended ? index === plan.phases.length - 1 : period.id === plan.current_phase;
        return (
          <li key={period.id} aria-current={now ? "step" : undefined}>
            <span>{now ? "当前" : "0" + (index + 1)}</span>
            <b>{period.label}</b>
            <small>{interval(period, plan.time_zone)}</small>
            <p>{period.guide?.headline || period.goal}</p>
            {period.guide && (
              <details>
                <summary>查看三步</summary>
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

type SwitchProps = { plan: PhaseSchedule; onChange: (plan: PhaseSchedule) => void };

function useSwitch({ plan, onChange }: SwitchProps) {
  const [choice, pick] = useState(plan.current_phase ?? plan.phases[0].id);
  const command = useCommand();
  function apply(phase_id: string | null) {
    const input = { revision: plan.revision, phase_id };
    void command.run(
      "/events/" + plan.event_id + "/phases/switch",
      "POST",
      input,
      (result: PhaseSchedule) => {
        pick(result.current_phase ?? result.phases[0].id);
        onChange(result);
      },
      phase_id ? "已切换，参加者的活动主页将显示这一段。" : "已恢复自动切换。",
    );
  }
  return { choice, pick, apply, ...command };
}

function PhaseSelect({
  plan,
  state,
}: {
  plan: PhaseSchedule;
  state: ReturnType<typeof useSwitch>;
}) {
  const { choice, pick, busy } = state;
  return (
    <label>
      指定时段
      <select value={choice} disabled={busy} onChange={(e) => pick(e.target.value)}>
        {plan.phases.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function SwitchPhase(props: SwitchProps) {
  const { plan } = props;
  const state = useSwitch(props);
  const { choice, apply, busy, issue, notice } = state;
  const selected = plan.phases.find((p) => p.id === choice)?.label;
  return (
    <div className="org-stack">
      <div className="org-row org-inputs">
        <PhaseSelect plan={plan} state={state} />
        <button
          type="button"
          className="ev-primary"
          disabled={busy || choice === plan.manual_phase}
          onClick={() => apply(choice)}
        >
          {busy ? "切换中…" : "手动切到" + selected}
        </button>
        {plan.manual_phase && (
          <button type="button" className="ev-ghost" disabled={busy} onClick={() => apply(null)}>
            恢复自动
          </button>
        )}
      </div>
      <small>手动选择会保持到恢复自动或活动结束。切换时段不会提前开放签到或投票。</small>
      {issue && (
        <p role="alert" className="ev-error">
          {issue}
        </p>
      )}
      {notice && (
        <p className="ap-ok" role="status">
          {notice}
        </p>
      )}
    </div>
  );
}

function mode(plan: PhaseSchedule, published: boolean, ended: boolean) {
  if (ended) return "活动已结束，保留时间线供回顾";
  if (plan.legacy) return "原时段保留中，升级后可以切换";
  if (!published) return "草稿预览，发布后可手动切换";
  if (plan.in_gap) return "自由交流，下一段将自动开始";
  if (plan.manual_phase) return "手动指定";
  const next = timeField(plan.next_at ?? undefined, plan.time_zone)
    .slice(5)
    .replace("T", " ");
  return next ? "自动切换 · 下次更新 " + next : "自动切换";
}

export function useTimeline(event: OwnedEvent) {
  const state = useResource<PhaseSchedule>("/events/" + event.id + "/phases");
  const [editing, edit] = useState(false);
  const [notice, announce] = useState("");
  const { data: plan, load, replace } = state;
  const next = plan?.next_at;
  useEffect(() => {
    if (!next || editing) return;
    const delay = Math.min(2_147_000_000, Math.max(1000, Date.parse(next) - Date.now() + 300));
    const timer = window.setTimeout(() => void load(), delay);
    return () => clearTimeout(timer);
  }, [next, load, editing, plan]);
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

type ToolProps = TimelineProps & { state: ReturnType<typeof useTimeline> };
function TimelineTools({ state, event, ended }: ToolProps) {
  const { data: plan, editing, edit, announce, saved, replace, loading } = state;
  if (!plan) return null;
  const published = event.status === "published";
  const canEdit = editable(plan) && event.info.starts_at && event.info.ends_at;
  return (
    <>
      <p className="org-muted">
        {mode(plan, published, ended)} · {plan.time_zone}
      </p>
      <Preview plan={plan} ended={ended} />
      {ended ? null : editing ? (
        <TimelineEditor plan={plan} info={event.info} onSave={saved} close={() => edit(false)} />
      ) : (
        <>
          {published && !plan.legacy && !loading && <SwitchPhase plan={plan} onChange={replace} />}
          {canEdit ? (
            <button
              type="button"
              className="ap-link"
              disabled={loading}
              onClick={() => {
                announce("");
                edit(true);
              }}
            >
              {plan.legacy ? "预览升级到五段" : "编辑时间线"}
            </button>
          ) : (
            <a href="#event-edit">先补齐活动起止时间</a>
          )}
        </>
      )}
    </>
  );
}

export function Timeline({
  event,
  ended,
  state,
}: TimelineProps & { state: ReturnType<typeof useTimeline> }) {
  return (
    <section id="event-timeline" className="ap-card org-stack" tabIndex={-1}>
      <div className="org-heading">
        <h2>活动时段</h2>
        <button
          type="button"
          className="ap-link"
          disabled={state.loading}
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
      <TimelineTools state={state} event={event} ended={ended || !!state.data?.ended} />
    </section>
  );
}
