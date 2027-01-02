import { useState } from "react";
import type { PhaseSchedule } from "@jiaoji/schema";
import type { Workspace } from "../manage";
import { Sheet } from "./ui";
import { useCommand } from "./resources";
import { captions } from "./timeline-options";

type Change = { state: Workspace; target: string | null; close: () => void };

function useSwitch({ state, target, close }: Change) {
  const { event, timeline } = state;
  const [base] = useState(timeline.data);
  const [choice] = useState(target);
  const command = useCommand();
  if (
    !base ||
    base.legacy ||
    state.ended ||
    event.info.time_pending ||
    event.status !== "published"
  )
    return null;
  const step = captions(base.phases, (row) => row.label).find((item) => item.id === choice);
  const stale = base.revision !== timeline.data?.revision || (choice !== null && !step);
  function apply(plan: PhaseSchedule) {
    const body = { revision: plan.revision, phase_id: choice };
    void command.run<PhaseSchedule>(
      "/events/" + event.id + "/phases/switch",
      "POST",
      body,
      (saved) => {
        timeline.replace(saved);
        timeline.announce(step ? "已切换到“" + step.caption + "”。" : "已恢复自动切换。");
        close();
      },
    );
  }
  return { step, stale, command, apply: () => apply(base) };
}

export function PhaseDialog(props: Change) {
  const change = useSwitch(props);
  if (!change) return null;
  const { step, stale, command, apply } = change;
  const hold = !!step && step.id === props.state.timeline.data?.current_phase;
  const heading = hold
    ? "停在“" + step.caption + "”？"
    : step
      ? "进入“" + step.caption + "”？"
      : "按活动时间自动切换？";
  const { close } = props;
  const { event } = props.state;
  return (
    <Sheet title={heading} close={close} busy={command.busy}>
      {hold ? (
        <p>活动结束前，除非手动切换或恢复自动，参加者会一直看到当前步骤。</p>
      ) : (
        <p>{event.member_count} 位参加者的主页会马上更新。你可以随时切回来。</p>
      )}
      {stale && <p role="alert">步骤刚有更新，请关闭后重新选择。</p>}
      {command.issue && (
        <p role="alert" className="ev-error">
          {command.issue} 请重新核对当前步骤。
        </p>
      )}
      <button
        className="host-primary"
        disabled={stale || command.busy}
        type="button"
        onClick={apply}
      >
        {command.busy ? "切换中…" : "确认切换"}
      </button>
    </Sheet>
  );
}
