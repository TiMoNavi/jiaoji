import type { EventMember, TaskItem } from "@jiaoji/schema";
import { useEffect, useState } from "react";
import { activityAction, newId } from "../activity-api";
import { api, errorText } from "@jiaoji/api-client";
import { Failure } from "./display";
import type { Tasks, Run } from "../activity-types";

const VERIFY: Record<TaskItem["verify"], string> = {
  self: "本人点完成",
  code: "输入现场口令",
  organizer: "主办方确认",
};
type SettingsProps = {
  eventId: string;
  activity: Tasks;
  run: Run;
  busy: boolean;
  onSaveConfig: (config: Tasks["config"]) => void;
};

function useTaskSettings({ activity, eventId }: SettingsProps) {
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
  return {
    config,
    data,
    items,
    setItems,
    people,
    task,
    setTask,
    failure,
    change,
    chosen,
    doneBy,
    loadPeople,
  };
}
type Settings = ReturnType<typeof useTaskSettings>;

export function TasksSettings(props: SettingsProps) {
  const settings = useTaskSettings(props);
  const { items, config, data, chosen, people, failure } = settings;
  return (
    <>
      {items.map((item, index) => renderTaskEditor(item, index, settings))}
      {renderTaskActions(settings, props)}
      {config.tasks.length > 0 && (
        <>
          <b>确认和撤销（{data.progress?.length ?? 0} 人打过卡）</b>
          {renderTaskSelect(settings)}
          {chosen && people && renderConfirmations(props, people, chosen, settings.doneBy)}
        </>
      )}
      <Failure text={failure} />
    </>
  );
}

function renderTaskEditor(item: TaskItem, index: number, settings: Settings) {
  const { change, data } = settings;
  return (
    <div key={item.id} className="act-team">
      {renderTaskFields(item, index, settings)}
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
  );
}

function renderTaskFields(item: TaskItem, index: number, { items, change, setItems }: Settings) {
  return (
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
        onChange={(event) => change(item.id, { verify: event.target.value as TaskItem["verify"] })}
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
  );
}

function renderTaskActions(
  { items, setItems, config }: Settings,
  { busy, onSaveConfig }: SettingsProps,
) {
  return (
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
  );
}

function renderTaskSelect({ task, setTask, people, loadPeople, config }: Settings) {
  return (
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
  );
}

function renderConfirmations(
  { busy, run, eventId, activity }: SettingsProps,
  people: EventMember[],
  chosen: TaskItem,
  doneBy: Set<string>,
) {
  return (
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
  );
}
