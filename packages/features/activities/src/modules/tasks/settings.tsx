import type { TaskItem } from "@jiaoji/schema";
import { useState } from "react";
import { newId } from "../../activity-api";
import type { Tasks, Run } from "../../activity-types";
import type { EventClock } from "../../manage/clock";
import { Discard, useDraft } from "../../manage/commands";
import { StaffDesk, RevealCode } from "../../manage/desk";
import { statusOf } from "../../manage/model";

const VERIFY: Record<TaskItem["verify"], string> = {
  self: "本人点完成",
  code: "输入现场口令",
  organizer: "现场人员确认",
};
type SettingsProps = {
  eventId: string;
  activity: Tasks;
  run: Run;
  clock: EventClock;
  busy: boolean;
  onSaveConfig: (config: Tasks["config"]) => Promise<boolean>;
};

function useTasks({ activity, onSaveConfig }: SettingsProps) {
  const { config, data } = activity;
  const form = useDraft(config.tasks);
  function update(id: string, patch: Partial<TaskItem>) {
    form.change(form.draft.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }
  function add() {
    form.change([...form.draft, { id: newId(), title: "", description: "", verify: "self" }]);
  }
  const remove = (id: string) => form.change(form.draft.filter((item) => item.id !== id));
  async function save() {
    const tasks = form.draft.map((item) => ({
      ...item,
      title: item.title.trim(),
      description: item.description.trim(),
    }));
    const changed = config.tasks.some(
      (previous) =>
        tasks.find((item) => item.id === previous.id)?.verify !== previous.verify &&
        data.progress?.some((row) => row.done.includes(previous.id)),
    );
    if (changed && !window.confirm("更换或删除验证方式会影响原有打卡的抽奖资格。确认保存？"))
      return;
    if (await onSaveConfig({ ...config, tasks })) form.reset();
  }
  return { ...form, add, remove, save, update };
}

export function TasksSettings(props: SettingsProps) {
  const form = useTasks(props);
  const { activity, busy, clock } = props;
  const done = activity.data.progress?.length ?? 0;
  const live = statusOf(activity, clock) === "已开放";
  return (
    <>
      <div className="ec-heading">
        <h4>打卡任务 · {activity.config.tasks.length} 项</h4>
        <small>{done} 人有打卡记录</small>
      </div>
      {!form.draft.length && (
        <p className="act-hint">添加任务，选择参与者自己完成、输入口令或请现场人员确认。</p>
      )}
      {form.draft.map((item, index) => (
        <TaskEditor
          key={item.id}
          item={item}
          index={index}
          form={form}
          code={live && item.verify === "code" ? activity.data.codes?.[item.id] : undefined}
        />
      ))}
      <TaskCommands form={form} busy={busy} />
      {!clock.draft && !!activity.config.tasks.length && <Marking {...props} />}
    </>
  );
}

type EditorProps = {
  item: TaskItem;
  index: number;
  form: ReturnType<typeof useTasks>;
  code?: string;
};

function TaskEditor({ item, index, form, code }: EditorProps) {
  const update = (patch: Partial<TaskItem>) => form.update(item.id, patch);
  return (
    <div className="act-team">
      <TaskFields item={item} index={index} form={form} />
      <label>
        说明（选填）
        <input
          value={item.description}
          maxLength={200}
          onChange={(event) => update({ description: event.target.value })}
        />
      </label>
      <div className="act-add">
        {code && <RevealCode key={code} value={code} />}
        <button type="button" className="ap-link ec-danger" onClick={() => form.remove(item.id)}>
          移除任务
        </button>
      </div>
    </div>
  );
}

function TaskFields({ item, index, form }: EditorProps) {
  const update = (patch: Partial<TaskItem>) => form.update(item.id, patch);
  return (
    <div className="act-form">
      <label>
        任务 {index + 1} 名称
        <input
          value={item.title}
          maxLength={40}
          onChange={(event) => update({ title: event.target.value })}
        />
      </label>
      <label>
        完成方式
        <select
          value={item.verify}
          onChange={(event) => update({ verify: event.target.value as TaskItem["verify"] })}
        >
          {Object.entries(VERIFY).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function TaskCommands({ form, busy }: { form: EditorProps["form"]; busy: boolean }) {
  return (
    <div className="act-add">
      <button
        type="button"
        className="ap-link"
        disabled={busy || form.draft.length >= 30}
        onClick={form.add}
      >
        添加任务
      </button>
      {form.changed && (
        <>
          <button
            type="button"
            className="ev-primary"
            onClick={() => void form.save()}
            disabled={busy || form.stale || form.draft.some((item) => !item.title.trim())}
          >
            保存任务
          </button>
          <Discard stale={form.stale} reset={form.reset} />
        </>
      )}
    </div>
  );
}

function Marking(props: SettingsProps) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="ec-stack">
      <button
        type="button"
        className="ev-ghost"
        aria-expanded={visible}
        onClick={() => setVisible(!visible)}
      >
        {visible ? "收起打卡名单" : "确认和撤销打卡"}
      </button>
      {visible && <StaffDesk {...props} manager />}
    </div>
  );
}
