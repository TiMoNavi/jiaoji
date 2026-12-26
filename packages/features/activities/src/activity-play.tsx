"use client";

/** 打卡任务和抽奖：参与者打卡、看中奖名单；主办方出任务、确认完成、设奖项、开奖。 */
import type { ActivityView, EventMember, LotteryData, TaskItem } from "@jiaoji/schema";
import { useEffect, useState } from "react";
import { activityAction, newId } from "./activity-api";
import { api, errorText } from "@jiaoji/api-client";

type Tasks = Extract<ActivityView, { kind: "tasks" }>;
type Lottery = Extract<ActivityView, { kind: "lottery" }>;
type Source = { id: string; title: string };
type Run = (task: () => Promise<unknown>) => Promise<boolean>;

const VERIFY: Record<TaskItem["verify"], string> = {
  self: "本人点完成",
  code: "输入现场口令",
  organizer: "主办方确认",
};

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

const Failure = ({ text }: { text: string }) =>
  text ? (
    <p role="alert" className="ev-error">
      {text}
    </p>
  ) : null;

export function TasksBlock({
  eventId,
  activity,
  role,
  onChange,
}: {
  eventId: string;
  activity: Tasks;
  role: string;
  onChange: () => Promise<unknown>;
}) {
  const { busy, error, act } = useAct(eventId, activity.id, onChange);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const { config, data } = activity;
  const locked =
    !activity.open || (config.closes_at !== null && Date.parse(config.closes_at) < Date.now());
  const count = config.tasks.filter((task) => data.done[task.id]).length;

  return (
    <div className="act-card">
      <h2>{activity.title}</h2>
      <p className="act-hint">
        {role === "member"
          ? `已完成 ${count} / ${config.tasks.length}`
          : "主办方不参与打卡，口令在活动管理页。"}
        {locked && " · 打卡已经结束"}
      </p>
      {config.tasks.map((task) => (
        <section key={task.id} className="act-team">
          <b>
            {data.done[task.id] ? "✓ " : ""}
            {task.title}
          </b>
          {task.description && <p>{task.description}</p>}
          {role === "member" && !data.done[task.id] && !locked && (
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
          )}
        </section>
      ))}
      <Failure text={error} />
    </div>
  );
}

function Winners({
  activity,
  onVoid,
}: {
  activity: Lottery;
  onVoid?: (winner: LotteryData["winners"][number]) => void;
}) {
  const { config, data } = activity;
  return config.prizes.map((prize) => {
    const drawn = data.winners.filter((winner) => winner.prize_id === prize.id);
    return (
      <p key={prize.id}>
        <b>
          {prize.name} × {prize.count}
        </b>
        ：{drawn.length === 0 && "还没开"}
        {drawn.map((winner) => (
          <span key={winner.user_id}>
            {winner.name}{" "}
            {onVoid && (
              <button type="button" className="ap-link" onClick={() => onVoid(winner)}>
                作废
              </button>
            )}{" "}
          </span>
        ))}
      </p>
    );
  });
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

export function TasksSettings({
  eventId,
  activity,
  run,
  busy,
  onSaveConfig,
}: {
  eventId: string;
  activity: Tasks;
  run: Run;
  busy: boolean;
  onSaveConfig: (config: Tasks["config"]) => void;
}) {
  const { config, data } = activity;
  const [items, setItems] = useState(config.tasks);
  const [people, setPeople] = useState<EventMember[] | null>(null);
  const [task, setTask] = useState("");
  const [failure, setFailure] = useState("");

  useEffect(() => setItems(config.tasks), [JSON.stringify(config.tasks)]);

  const change = (id: string, patch: Partial<TaskItem>) =>
    setItems(items.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  const chosen = config.tasks.find((item) => item.id === task);
  const doneBy = new Set(
    (data.progress ?? []).filter((row) => row.done.includes(task)).map((row) => row.user_id),
  );

  function loadPeople() {
    api<{ items: EventMember[] }>(`/events/${eventId}/members`).then(
      (list) =>
        setPeople(
          list.items.filter((member) => member.state === "active" && member.role === "member"),
        ),
      (reason) => setFailure(errorText(reason)),
    );
  }

  return (
    <>
      {items.map((item, index) => (
        <div key={item.id} className="act-team">
          <div className="act-add">
            <input
              aria-label={`任务 ${index + 1} 名称`}
              placeholder="任务名称"
              maxLength={40}
              value={item.title}
              onChange={(event) => change(item.id, { title: event.target.value })}
            />
            <select
              aria-label={`任务 ${index + 1} 完成方式`}
              value={item.verify}
              onChange={(event) =>
                change(item.id, { verify: event.target.value as TaskItem["verify"] })
              }
            >
              {Object.entries(VERIFY).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="ap-link"
              onClick={() => setItems(items.filter((other) => other.id !== item.id))}
            >
              删
            </button>
          </div>
          <div className="act-add">
            <input
              aria-label={`任务 ${index + 1} 说明`}
              placeholder="说明（可不填）"
              maxLength={200}
              value={item.description}
              onChange={(event) => change(item.id, { description: event.target.value })}
            />
          </div>
          {data.codes?.[item.id] && (
            <p className="act-hint">
              现场口令：<b>{data.codes[item.id]}</b>
            </p>
          )}
        </div>
      ))}
      <div className="act-add">
        <button
          type="button"
          className="ap-link"
          disabled={items.length >= 30}
          onClick={() =>
            setItems([...items, { id: newId(), title: "", description: "", verify: "self" }])
          }
        >
          ＋ 任务
        </button>
        {JSON.stringify(items) !== JSON.stringify(config.tasks) && (
          <button
            type="button"
            className="ev-primary"
            disabled={busy || items.some((item) => !item.title.trim())}
            onClick={() => onSaveConfig({ ...config, tasks: items })}
          >
            保存任务
          </button>
        )}
      </div>

      {config.tasks.length > 0 && (
        <>
          <b>确认和撤销（{data.progress?.length ?? 0} 人打过卡）</b>
          <div className="act-add">
            <select
              aria-label="要确认的任务"
              value={task}
              onChange={(event) => {
                setTask(event.target.value);
                if (!people) loadPeople();
              }}
            >
              <option value="">选一个任务</option>
              {config.tasks.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
          </div>
          {chosen && people && (
            <ul className="act-rows">
              {people.map((person) => (
                <li key={person.user_id}>
                  <label>
                    <input
                      type="checkbox"
                      disabled={busy}
                      checked={doneBy.has(person.user_id)}
                      onChange={(event) =>
                        void run(() =>
                          activityAction(eventId, activity.id, "mark", {
                            user_id: person.user_id,
                            task_id: chosen.id,
                            done: event.target.checked,
                          }),
                        )
                      }
                    />{" "}
                    {person.display_name}
                  </label>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <Failure text={failure} />
    </>
  );
}

export function LotterySettings({
  eventId,
  activity,
  checkins,
  taskLists,
  run,
  busy,
  onSave,
}: {
  eventId: string;
  activity: Lottery;
  checkins: Source[];
  taskLists: Source[];
  run: Run;
  busy: boolean;
  onSave: (change: { config?: Lottery["config"]; links?: Record<string, string> }) => void;
}) {
  const { config, data, links } = activity;
  const [prizes, setPrizes] = useState(config.prizes);

  useEffect(() => setPrizes(config.prizes), [JSON.stringify(config.prizes)]);

  const act = (action: string, input: unknown) =>
    run(() => activityAction(eventId, activity.id, action, input));

  function link(slot: string, id: string) {
    const { [slot]: _old, ...rest } = links;
    onSave({ links: id ? { ...rest, [slot]: id } : rest });
  }

  const sources = [
    { slot: "attendees", label: "只抽签到过的人", list: checkins },
    { slot: "completions", label: "只抽完成打卡的人", list: taskLists },
  ];

  return (
    <>
      <div className="act-form">
        {sources.map(({ slot, label, list }) => (
          <label key={slot} className="act-link">
            <span>{label}</span>
            <select
              value={links[slot] ?? ""}
              disabled={busy}
              onChange={(event) => link(slot, event.target.value)}
            >
              <option value="">不限</option>
              {list.map((source) => (
                <option key={source.id} value={source.id}>
                  {source.title}
                </option>
              ))}
            </select>
          </label>
        ))}
        {links.completions && (
          <label className="act-link">
            <span>至少完成几项</span>
            <input
              key={config.min_tasks}
              type="number"
              min={1}
              max={30}
              disabled={busy}
              defaultValue={config.min_tasks}
              onBlur={(event) => {
                const min_tasks = Number(event.target.value);
                if (min_tasks !== config.min_tasks) onSave({ config: { ...config, min_tasks } });
              }}
            />
          </label>
        )}
      </div>

      {prizes.map((prize, index) => (
        <div key={prize.id} className="act-add">
          <input
            aria-label={`奖项 ${index + 1} 名称`}
            placeholder="奖项名称"
            maxLength={40}
            value={prize.name}
            onChange={(event) =>
              setPrizes(
                prizes.map((p) => (p.id === prize.id ? { ...p, name: event.target.value } : p)),
              )
            }
          />
          <input
            aria-label={`奖项 ${index + 1} 名额`}
            type="number"
            min={1}
            max={100}
            value={prize.count}
            onChange={(event) =>
              setPrizes(
                prizes.map((p) =>
                  p.id === prize.id ? { ...p, count: Number(event.target.value) } : p,
                ),
              )
            }
          />
          <button
            type="button"
            className="ap-link"
            onClick={() => setPrizes(prizes.filter((p) => p.id !== prize.id))}
          >
            删
          </button>
          {config.prizes.some((p) => p.id === prize.id) && (
            <button
              type="button"
              className="ev-primary"
              disabled={
                busy || data.winners.filter((w) => w.prize_id === prize.id).length >= prize.count
              }
              onClick={() => {
                if (window.confirm(`现在开“${prize.name}”？中奖名单本场所有人可见。`)) {
                  void act("draw", { prize_id: prize.id });
                }
              }}
            >
              开奖
            </button>
          )}
        </div>
      ))}
      <div className="act-add">
        <button
          type="button"
          className="ap-link"
          disabled={prizes.length >= 10}
          onClick={() => setPrizes([...prizes, { id: newId(), name: "", count: 1 }])}
        >
          ＋ 奖项
        </button>
        {JSON.stringify(prizes) !== JSON.stringify(config.prizes) && (
          <button
            type="button"
            className="ev-primary"
            disabled={busy || prizes.some((prize) => !prize.name.trim())}
            onClick={() => onSave({ config: { ...config, prizes } })}
          >
            保存奖项
          </button>
        )}
      </div>

      <b>中奖名单（还能抽 {data.remaining ?? 0} 人）</b>
      <Winners
        activity={activity}
        onVoid={(winner) => {
          if (window.confirm(`作废 ${winner.name} 的中奖？作废后这个人不会再被抽中。`)) {
            void act("void", { user_id: winner.user_id });
          }
        }}
      />
    </>
  );
}
