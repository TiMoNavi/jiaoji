import { useState, type FormEvent } from "react";
import {
  PhaseLimits,
  type EventInfo,
  type PhaseSchedule,
  type SavePhaseSchedule,
} from "@jiaoji/schema";
import { errorText } from "@jiaoji/api-client";
import { useCommand } from "./resources";
import { TimelineFields } from "./timeline-fields";
import { TimelineRows } from "./timeline-rows";
import {
  addedStep,
  affectsCurrent,
  confirmationFor,
  deletionIssue,
  editorFields,
  inTimeZone,
  moveStep,
  scheduleChange,
  type PeriodInput,
} from "./timeline-model";
import type { EntryChoice } from "./entries-model";

type EditorProps = {
  plan: PhaseSchedule;
  info: EventInfo;
  count: number;
  entries: EntryChoice[];
  onEdit: (value: boolean) => void;
  onSave: (next: PhaseSchedule) => void;
};
type Draft = { base: PhaseSchedule; fields: PeriodInput[]; selected?: string; message?: string };
type ScheduleEditor = ReturnType<typeof useEditor>;

function useChanges(props: EditorProps) {
  const [draft, store] = useState<Draft>();
  const [issue, fail] = useState("");
  const [review, confirm] = useState<{ current_phase: string; affected_count: number }>();
  const [upgraded, upgrade] = useState(false);
  const command = useCommand();
  const initial: Draft = draft ?? { base: props.plan, fields: editorFields(props.plan) };
  const editing = !!draft || props.plan.legacy;
  const stale = initial.base.revision !== props.plan.revision;
  function reset() {
    fail("");
    confirm(undefined);
    command.clear();
  }
  function update(patch: Partial<Draft>) {
    reset();
    store({ ...initial, message: undefined, ...patch });
    props.onEdit(true);
  }
  function close() {
    reset();
    store(undefined);
    upgrade(false);
    props.onEdit(false);
  }
  return {
    ...initial,
    editing,
    stale,
    update,
    close,
    issue: issue || command.issue,
    fail,
    review,
    confirm,
    command,
    upgraded,
    upgrade,
  };
}

function persist(
  props: EditorProps,
  state: ReturnType<typeof useChanges>,
  input: SavePhaseSchedule,
) {
  const { plan, onSave } = props;
  state.fail("");
  void state.command.run(
    "/events/" + plan.event_id + "/phases",
    "PUT",
    input,
    (next: PhaseSchedule) => {
      state.close();
      onSave(next);
    },
    "",
    (error) => {
      const impact = confirmationFor(error, plan, input);
      if (!impact) return false;
      state.confirm(impact);
      return true;
    },
  );
}

function useSave(props: EditorProps, state: ReturnType<typeof useChanges>) {
  const { plan, count, info } = props;
  const { fields, base, upgraded, review, command, stale } = state;
  function submit(event: FormEvent) {
    event.preventDefault();
    if (stale || command.busy) return;
    try {
      const input = scheduleChange(base, fields, info, upgraded);
      if (!review && plan.current_phase && affectsCurrent(plan, input)) {
        state.confirm({ current_phase: plan.current_phase, affected_count: count });
        return;
      }
      persist(props, state, review ? { ...input, confirm_current: review.current_phase } : input);
    } catch (reason) {
      state.fail(errorText(reason));
    }
  }
  function changeZone(time_zone: string) {
    try {
      const converted = inTimeZone(base, fields, time_zone);
      state.update({ base: { ...base, time_zone }, fields: converted });
    } catch (reason) {
      state.fail(errorText(reason));
    }
  }
  return { submit, changeZone };
}

function useEditor(props: EditorProps) {
  const state = useChanges(props);
  const requests = useSave(props, state);
  const { fields, update, selected } = state;
  function select(id: string) {
    update({ selected: selected === id ? undefined : id });
  }
  function change(index: number, patch: Partial<PeriodInput>) {
    update({ fields: fields.map((field, i) => (i === index ? { ...field, ...patch } : field)) });
  }
  function add() {
    if (fields.length >= PhaseLimits.max) return;
    const item = addedStep(fields.length + 1);
    update({ fields: [...fields, item], selected: item.id });
  }
  function remove(id: string) {
    if (deletionIssue(fields, id, props.plan.current_phase)) return;
    update({
      fields: fields.filter((field) => field.id !== id),
      selected: undefined,
      message: "这一步已移出，保存后生效。",
    });
  }
  function move(from: number, to: number) {
    const next = moveStep(fields, from, to);
    if (next === fields) return;
    update({
      fields: next,
      message: fields[from].label + "移到第" + (to + 1) + "步，原时间已保留。",
    });
  }
  return { ...state, ...requests, select, change, add, remove, move, props };
}

const zones = Intl.supportedValuesOf?.("timeZone") ?? [];
function TimeZone({ editor }: { editor: ScheduleEditor }) {
  const zone = editor.base.time_zone;
  const available = new Set(["Asia/Shanghai", "UTC", zone, ...zones]);
  return (
    <details className="timeline-zone">
      <summary>活动时区 · {zone}</summary>
      <label>
        活动时区
        <select value={zone} onChange={(e) => editor.changeZone(e.target.value)}>
          {Array.from(available).map((key) => (
            <option key={key} value={key}>
              {key === "Asia/Shanghai" ? "上海 · 北京时间" : key}
            </option>
          ))}
        </select>
      </label>
      <small>
        切换时区会换算步骤时间。活动资料和海报仍用北京时间，步骤之间的空档显示为自由交流。
      </small>
    </details>
  );
}

function UpgradeCheck({ editor }: { editor: ScheduleEditor }) {
  return (
    <label className="org-check">
      <input
        type="checkbox"
        required
        checked={editor.upgraded}
        onChange={(e) => editor.upgrade(e.target.checked)}
      />
      已核对新版安排，确认升级。原记录保留。
    </label>
  );
}

function SaveControls({ editor }: { editor: ScheduleEditor }) {
  const { review, stale, command, props, close, confirm, issue } = editor;
  const { plan } = props;
  return (
    <div className="org-stack" aria-live="polite">
      {stale && <p className="ev-error">时段刚有更新，请取消编辑后按最新安排重新修改。</p>}
      {issue && (
        <p role="alert" className="ev-error">
          {issue}
        </p>
      )}
      {plan.legacy && <UpgradeCheck editor={editor} />}
      {review && (
        <p className="timeline-warning" role="alert">
          确认修改正在进行的步骤？保存后，{review.affected_count} 位参加者会立即看到变化。
        </p>
      )}
      <div className="org-row">
        <button className="ev-primary" type="submit" disabled={command.busy || stale}>
          {command.busy
            ? "正在保存…"
            : review
              ? "确认保存"
              : plan.legacy
                ? "确认升级并保存"
                : "保存时间线"}
        </button>
        {review && (
          <button type="button" className="ev-ghost" onClick={() => confirm(undefined)}>
            返回修改
          </button>
        )}
        <button type="button" className="ev-ghost" onClick={close}>
          取消编辑
        </button>
      </div>
    </div>
  );
}

function EditRow({ editor, index }: { editor: ScheduleEditor; index: number }) {
  const { fields, props } = editor;
  const { info, entries, plan, count } = props;
  const value = fields[index];
  return (
    <TimelineFields
      value={value}
      entries={entries}
      untimed={!!info.untimed || !!info.time_pending}
      impact={plan.current_phase === value.id ? count : undefined}
      change={(patch) => editor.change(index, patch)}
      blocked={deletionIssue(fields, value.id, plan.current_phase)}
      remove={() => editor.remove(value.id)}
    >
      <SaveControls editor={editor} />
    </TimelineFields>
  );
}

function EditorHeader({ editor }: { editor: ScheduleEditor }) {
  const { editing, fields, select } = editor;
  return (
    <div className="org-heading">
      <small>按住左边拖动，或点箭头排序。点名称可以修改。</small>
      {!editing && (
        <button className="ap-link" type="button" onClick={() => select(fields[0].id)}>
          编辑时间线
        </button>
      )}
    </div>
  );
}

export function TimelineEditor(props: EditorProps) {
  const editor = useEditor(props);
  const { fields, editing, selected, command, move, select } = editor;
  const { info, plan, entries } = props;
  return (
    <form
      className="org-stack org-inputs timeline-edit"
      onSubmit={editor.submit}
      inert={command.busy}
      aria-busy={command.busy}
    >
      <EditorHeader editor={editor} />
      {!info.untimed && !info.time_pending && <TimeZone editor={editor} />}
      {plan.upgrade_note && <p className="org-note">{plan.upgrade_note}</p>}
      <TimelineRows
        fields={fields}
        entries={entries}
        now={plan.current_phase}
        selected={selected}
        select={select}
        move={move}
      >
        {(index) => <EditRow editor={editor} index={index} />}
      </TimelineRows>
      <button
        type="button"
        className="timeline-add"
        disabled={fields.length >= PhaseLimits.max}
        onClick={editor.add}
      >
        ＋ 添加一步 · {fields.length}/{PhaseLimits.max}
      </button>
      {editing && <small role="status">{editor.message || "保存后参加者才会看到新的安排。"}</small>}
      {editing && !selected && <SaveControls editor={editor} />}
    </form>
  );
}
