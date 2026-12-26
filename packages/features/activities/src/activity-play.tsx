"use client";

/** 打卡任务和抽奖：参与者打卡、看中奖名单；主办方出任务、确认完成、设奖项、开奖。 */
import type { TaskItem } from "@jiaoji/schema";
import { useState } from "react";
import { activityAction } from "./activity-api";
import { errorText } from "@jiaoji/api-client";
import { Failure, Winners } from "./play/display";
import type { Tasks, Lottery } from "./activity-types";

export { TasksSettings } from "./play/task-settings";
export { LotterySettings } from "./play/lottery-settings";

function useAct(eventId: string, activityId: string, onChange: () => Promise<unknown>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function act(action: string, input: unknown) {
    setBusy(true);
    setError("");
    try {
      await activityAction(eventId, activityId, action, input);
      await onChange();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, act };
}

type TasksProps = {
  eventId: string;
  activity: Tasks;
  role: string;
  onChange: () => Promise<unknown>;
};

function useTasks({ eventId, activity, role, onChange }: TasksProps) {
  const { busy, error, act } = useAct(eventId, activity.id, onChange);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const { config, data } = activity;
  const locked =
    !activity.open || (config.closes_at !== null && Date.parse(config.closes_at) < Date.now());
  const count = config.tasks.filter((task) => data.done[task.id]).length;
  return { busy, error, act, codes, setCodes, config, data, locked, count, role };
}
type Progress = ReturnType<typeof useTasks>;

export function TasksBlock(props: TasksProps) {
  const progress = useTasks(props);
  const { config, role, count, locked, error } = progress;
  const { activity } = props;
  return (
    <div className="act-card">
      <h2>{activity.title}</h2>
      <p className="act-hint">
        {role === "member"
          ? `已完成 ${count} / ${config.tasks.length}`
          : "主办方不参与打卡，口令在活动管理页。"}
        {locked && " · 打卡已经结束"}
      </p>
      {config.tasks.map((task) => renderTask(task, progress))}
      <Failure text={error} />
    </div>
  );
}

function renderTask(task: TaskItem, progress: Progress) {
  const { role, data, locked } = progress;
  return (
    <section key={task.id} className="act-team">
      <b>
        {data.done[task.id] ? "✓ " : ""}
        {task.title}
      </b>
      {task.description && <p>{task.description}</p>}
      {role === "member" && !data.done[task.id] && !locked && renderCompletion(task, progress)}
    </section>
  );
}

function renderCompletion(task: TaskItem, { busy, act, codes, setCodes }: Progress) {
  return (
    <div className="act-add">
      {task.verify === "organizer" ? (
        <span className="act-hint">完成后找主办方确认</span>
      ) : (
        <>
          {task.verify === "code" && (
            <input
              aria-label={`${task.title}的口令`}
              placeholder="现场口令"
              maxLength={12}
              value={codes[task.id] ?? ""}
              onChange={(event) => setCodes({ ...codes, [task.id]: event.target.value })}
            />
          )}
          <button
            type="button"
            className="ev-ghost"
            disabled={busy || (task.verify === "code" && !codes[task.id]?.trim())}
            onClick={() => void act("complete", { task_id: task.id, code: codes[task.id] })}
          >
            打卡
          </button>
        </>
      )}
    </div>
  );
}

export function LotteryBlock({ activity, role }: { activity: Lottery; role: string }) {
  return (
    <div className="act-card">
      <h2>{activity.title}</h2>
      {role === "member" && (
        <p className="act-hint">
          {activity.data.eligible ? "你在抽奖范围里。" : "你现在还不在抽奖范围里。"}
          开奖由主办方进行。
        </p>
      )}
      <Winners activity={activity} />
    </div>
  );
}
