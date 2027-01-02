"use client";
import { CloudState } from "@jiaoji/web-kit/sky";
import { useState } from "react";
import type { TaskItem } from "@jiaoji/schema";
import { nextLinks } from "../../resource-links";
import type { Tasks, BlockProps } from "../../activity-types";
import { Heading } from "../../activity-controls";
import { activityHref, displayTime, stageOf } from "../../activity-state";
import { useAct } from "../../teams/actions";

function useProgress(props: BlockProps<Tasks>) {
  const { eventId, activity, onChange, ended, participant } = props;
  const phase = stageOf(activity, ended);
  const actions = useAct(eventId, activity.id, onChange);
  const { tasks } = activity.config;
  const count = tasks.filter((task) => activity.data.done[task.id]).length;
  const summary = participant ? `已完成 ${count} / ${tasks.length} 项` : "主办方不参加打卡。";
  return { props, phase, tasks, count, summary, ...actions };
}
type Progress = ReturnType<typeof useProgress>;
type TaskProps = { task: TaskItem; progress: Progress };
export function TasksBlock(props: BlockProps<Tasks>) {
  const progress = useProgress(props);
  const { activity, onsite, code, eventId, items } = props;
  const { tasks, summary, alert } = progress;
  const desk = `/organizer/${eventId}/checkin/${activity.id}?code=${encodeURIComponent(code)}#desk`;
  return (
    <>
      <Heading {...props} summary={summary} />
      {onsite && (
        <a className="ac-link" href={desk}>
          工作人员确认打卡
        </a>
      )}
      {alert}
      {!tasks.length && <CloudState className="ac-empty">主办方还没安排打卡任务。</CloudState>}
      <div className="ac-cards">
        {tasks.map((task) => (
          <TaskCard key={task.id} task={task} progress={progress} />
        ))}
      </div>
      {nextLinks(items, activity.id).map(({ item, label }) => (
        <a key={item.id} className="ac-secondary" href={activityHref(code, item)}>
          {label}
        </a>
      ))}
    </>
  );
}
function TaskCard({ task, progress }: TaskProps) {
  const { props, phase } = progress;
  const done = props.activity.data.done[task.id];
  const method = { organizer: "现场确认", code: "口令打卡", self: "自行打卡" }[task.verify];
  return (
    <article className="ac-card" data-ac-target={task.id} tabIndex={-1}>
      <div className="ac-title">
        <h3>{task.title}</h3>
        <span className="ac-badge" data-active={!!done}>
          {done ? "已完成" : method}
        </span>
      </div>
      {task.description && <p>{task.description}</p>}
      {done ? (
        <p className="ac-meta">
          {displayTime(done, props.timeZone)} · {method}
        </p>
      ) : (
        phase === "active" && props.participant && <Completion task={task} progress={progress} />
      )}
    </article>
  );
}
function Completion({ task, progress: { busy, act } }: TaskProps) {
  const [value, set] = useState("");
  if (task.verify === "organizer")
    return <p className="ac-muted">完成后，请找现场工作人员确认。</p>;
  const code = task.verify === "code" ? value.trim() : undefined;
  return (
    <form
      className="ac-actions"
      onSubmit={(event) => {
        event.preventDefault();
        void act("complete", { task_id: task.id, code }, "打卡成功");
      }}
    >
      {code !== undefined && (
        <label className="ac-field">
          现场口令
          <input
            value={value}
            required
            maxLength={12}
            autoComplete="off"
            onChange={(e) => set(e.target.value)}
            aria-label={task.title + "的口令"}
          />
        </label>
      )}
      <button className="ac-secondary" type="submit" disabled={busy || code === ""}>
        {code === undefined ? "确认打卡" : "提交口令"}
      </button>
    </form>
  );
}
