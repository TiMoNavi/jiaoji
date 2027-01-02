"use client";
import { useState } from "react";
import type { TaskItem } from "@jiaoji/schema";
import type { Tasks, Lottery, BlockProps } from "./activity-types";
import { Heading, Management } from "./activity-controls";
import { activityHref, displayTime, stageOf } from "./activity-state";
import { useAct } from "./teams/actions";
export { TasksSettings } from "./play/task-settings";
export { LotterySettings } from "./play/lottery-settings";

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
  const lottery = items.find(
    (item) => item.open && item.kind === "lottery" && item.links.completions === activity.id,
  );
  return (
    <>
      <Heading {...props} summary={summary} />
      {onsite && (
        <a className="ac-link" href={desk}>
          工作人员确认打卡
        </a>
      )}
      {alert}
      {!tasks.length && <p className="ac-empty">主办方还没安排打卡任务。</p>}
      <div className="ac-cards">
        {tasks.map((task) => (
          <TaskCard key={task.id} task={task} progress={progress} />
        ))}
      </div>
      {lottery && (
        <a className="ac-secondary" href={activityHref(code, lottery)}>
          查看抽奖资格
        </a>
      )}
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

function lotteryHint(props: BlockProps<Lottery>) {
  const { activity, participant, ended } = props;
  if (!participant) return "主办方负责开奖，不参加抽奖。";
  if (ended) return "活动已结束，查看已公布的中奖名单。";
  if (activity.data.eligible) return "你已满足抽奖条件，等待主办方开奖。";
  return activity.data.eligibility_reasons.join(" · ") || "还未达到抽奖条件。";
}

function Conditions(props: BlockProps<Lottery>) {
  const { activity, code, items } = props;
  const checks = items.find(
    (item) => item.kind === "checkin" && item.id === activity.links.attendees && item.open,
  );
  const tasks = items.find(
    (item) => item.kind === "tasks" && item.id === activity.links.completions && item.open,
  );
  if (!checks && !tasks) return null;
  return (
    <div className="ac-stack">
      <h3>参加条件</h3>
      <div className="ac-actions">
        {checks && (
          <a className="ac-secondary" href={activityHref(code, checks)}>
            {checks.kind === "checkin" && checks.data.checked_in_at && !checks.data.historical
              ? "已签到 · 查看记录"
              : "去签到"}
          </a>
        )}
        {tasks && (
          <a className="ac-secondary" href={activityHref(code, tasks)}>
            至少完成 {activity.config.min_tasks} 项打卡
          </a>
        )}
      </div>
    </div>
  );
}
export function LotteryBlock(props: BlockProps<Lottery>) {
  const { activity, eventId, organizer, participant, ended } = props;
  const { config, data } = activity;
  return (
    <>
      <Heading
        {...props}
        summary={lotteryHint(props)}
        status={participant && data.eligible && !ended ? "具备资格" : undefined}
      />
      {organizer && (
        <Management eventId={eventId} activityId={activity.id}>
          管理开奖
        </Management>
      )}
      {participant && !ended && <Conditions {...props} />}
      {!config.prizes.length && <p className="ac-empty">暂时还没有奖项。</p>}
      {data.empty_reason && organizer && <p className="ac-warning">{data.empty_reason}</p>}
      <Prizes activity={activity} />
    </>
  );
}

function Prizes({ activity }: { activity: Lottery }) {
  const { config, data } = activity;
  return (
    <div className="ac-cards">
      {config.prizes.map((prize) => {
        const winners = data.winners.filter((winner) => winner.prize_id === prize.id);
        return (
          <article key={prize.id} className="ac-card">
            <div className="ac-title">
              <h3>{prize.name}</h3>
              <span className="ac-badge">{prize.count} 份</span>
            </div>
            {winners.length ? (
              <>
                <h4>中奖名单</h4>
                <ul className="ac-gaps">
                  {winners.map((winner) => (
                    <li key={winner.user_id}>{winner.name}</li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="ac-muted">暂无中奖记录</p>
            )}
          </article>
        );
      })}
    </div>
  );
}
