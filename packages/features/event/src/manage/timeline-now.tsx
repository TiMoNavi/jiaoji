import { useState } from "react";
import type { PhaseSchedule } from "@jiaoji/schema";
import { useCommand } from "./resources";
import { captions } from "./timeline-options";

type SwitchProps = {
  compact?: boolean;
  plan: PhaseSchedule;
  count: number;
  disabled: boolean;
  onChange: (next: PhaseSchedule, message: string) => void;
};

function useSwitch({ plan, onChange }: SwitchProps) {
  const phases = captions(plan.phases, (step) => step.label);
  const index = phases.findIndex((item) => item.id === plan.current_phase);
  const current = phases[index];
  const next = phases[index + 1];
  const [choice, pick] = useState(current?.id ?? plan.phases[0].id);
  const [target, review] = useState<string | null>();
  const selected = phases.find((item) => item.id === choice);
  const command = useCommand();
  function apply() {
    if (target === undefined) return;
    const input = { revision: plan.revision, phase_id: target };
    void command.run(
      "/events/" + plan.event_id + "/phases/switch",
      "POST",
      input,
      (result: PhaseSchedule) => {
        review(undefined);
        const changed = phases.find((item) => item.id === result.current_phase);
        const message = target
          ? "已切换到“" + changed?.caption + "”，参加者会看到新的安排。"
          : "已恢复自动切换。";
        onChange(result, message);
      },
    );
  }
  return { choice, pick, current, next, selected, apply, target, review, phases, ...command };
}

type Controls = { props: SwitchProps; state: ReturnType<typeof useSwitch> };

function Buttons({ props, state }: Controls) {
  const { plan } = props;
  const { choice, pick, selected, next, review } = state;
  const timed = plan.phases.some((step) => step.starts_at || step.until);
  return (
    <div className="org-row org-inputs timeline-actions">
      {next && (
        <button type="button" className="ev-primary" onClick={() => review(next.id)}>
          {state.current ? "进入下一步" : "进入第一步"} · {next.caption}
        </button>
      )}
      <label>
        指定时段
        <select value={choice} onChange={(e) => pick(e.target.value)}>
          {state.phases.map((p) => (
            <option key={p.id} value={p.id}>
              {p.caption}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className="ev-ghost"
        disabled={choice === plan.manual_phase || (!timed && choice === plan.current_phase)}
        onClick={() => review(choice)}
      >
        手动切到{selected?.caption}
      </button>
      {timed && plan.manual_phase && (
        <button type="button" className="ap-link" onClick={() => review(null)}>
          恢复自动
        </button>
      )}
    </div>
  );
}

function ConfirmSwitch({ props, state }: Controls) {
  const label = state.phases.find((item) => item.id === state.target)?.caption;
  return (
    <div className="timeline-confirm" role="group" aria-label="确认切换时段">
      <strong>{label ? "进入“" + label + "”？" : "按活动时间自动切换？"}</strong>
      <p>{props.count} 位参加者的主页会马上更新。你可以随时切回来。</p>
      <div className="org-row">
        <button type="button" className="ev-primary" onClick={state.apply}>
          {state.busy ? "切换中…" : "确认切换"}
        </button>
        <button
          type="button"
          className="ev-ghost"
          onClick={() => {
            state.review(undefined);
            state.clear();
          }}
        >
          取消
        </button>
      </div>
    </div>
  );
}

export function SwitchPhase(props: SwitchProps) {
  const state = useSwitch(props);
  const { busy, current, issue, target } = state;
  return (
    <div className="org-stack timeline-now" inert={busy || props.disabled} aria-busy={busy}>
      {!props.compact && (
        <>
          <div className="org-row">
            <span className="timeline-number">现在</span>
            <strong>{current?.caption ?? "等待开始"}</strong>
          </div>
          {current && <p>{current.guide?.headline || current.goal}</p>}
        </>
      )}
      {(!current || props.plan.phases.length > 1 || props.plan.manual_phase) &&
        (target === undefined ? (
          <Buttons props={props} state={state} />
        ) : (
          <ConfirmSwitch props={props} state={state} />
        ))}
      {props.disabled && <small>请先完成或取消步骤编辑，再切换时段。</small>}
      {issue && (
        <p role="alert" className="ev-error">
          {issue}
        </p>
      )}
    </div>
  );
}
