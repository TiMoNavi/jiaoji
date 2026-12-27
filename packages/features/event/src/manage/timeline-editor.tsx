import type { EventInfo, PhaseSchedule } from "@jiaoji/schema";
import { useState, type FormEvent } from "react";
import { errorText } from "@jiaoji/api-client";
import { editable, initialFields, scheduleChange, inTimeZone } from "./timeline-model";
import { useCommand } from "./resources";

type EditorProps = {
  plan: PhaseSchedule;
  info: EventInfo;
  onSave: (next: PhaseSchedule) => void;
  close: () => void;
};

type TimeInput = ReturnType<typeof initialFields>[number];

type FieldProps = { index: number; value: TimeInput; change: (patch: Partial<TimeInput>) => void };
function PeriodBounds({ index, value, change }: FieldProps) {
  if (index === 0 || index === 4) return null;
  return (
    <>
      <label>
        开始时间
        <input
          required
          disabled={index === 1}
          type="datetime-local"
          value={value.starts_at}
          onChange={(e) => change({ starts_at: e.target.value })}
        />
      </label>
      <label>
        结束时间
        <input
          required
          type="datetime-local"
          value={value.until}
          onChange={(e) => change({ until: e.target.value })}
        />
      </label>
    </>
  );
}

function EditPeriod({ index, value, change }: FieldProps) {
  return (
    <fieldset className="org-period">
      <legend>第 {index + 1} 段</legend>
      <label>
        名称
        <input
          required
          maxLength={20}
          value={value.label}
          onChange={(e) => change({ label: e.target.value })}
        />
      </label>
      <label>
        参加者看到的主线
        <input
          required
          maxLength={40}
          value={value.headline}
          onChange={(e) => change({ headline: e.target.value })}
        />
      </label>
      <PeriodBounds index={index} value={value} change={change} />
      {index === 0 && <small>在活动开场时结束</small>}
      {index === 4 && <small>从活动结束时开始</small>}
    </fieldset>
  );
}

function useTimeFields(plan: PhaseSchedule) {
  const [base, setBase] = useState(plan);
  const [fields, setFields] = useState(() => initialFields(editable(base) ?? [], base.time_zone));
  function setZone(zone: string) {
    const converted = inTimeZone(base, fields, zone);
    setFields(converted);
    setBase({ ...base, time_zone: zone });
  }
  return { base, fields, setFields, setZone };
}

function useEditor({ plan, info, onSave }: EditorProps) {
  const { base, fields, setFields, setZone } = useTimeFields(plan);
  const [confirmed, confirm] = useState(false);
  const [error, fail] = useState("");
  const command = useCommand();
  function switchZone(zone: string) {
    try {
      setZone(zone);
      fail("");
      command.clear();
    } catch (reason) {
      fail(errorText(reason));
    }
  }
  function change(index: number, patch: Partial<TimeInput>) {
    setFields((list) => list.map((p, i) => (i === index ? { ...p, ...patch } : p)));
    fail("");
    command.clear();
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    try {
      const input = scheduleChange(base, fields, info, confirmed);
      fail("");
      void command.run("/events/" + plan.event_id + "/phases", "PUT", input, onSave);
    } catch (reason) {
      fail(errorText(reason));
    }
  }
  const stale = base.revision !== plan.revision;
  const status = { stale, busy: command.busy, error: error || command.issue };
  const time = { fields, change, zone: base.time_zone, switchZone };
  return { ...time, ...status, confirmed, confirm, submit };
}

const zones = Intl.supportedValuesOf?.("timeZone") ?? [];
function ZoneSelect({ editor }: { editor: ReturnType<typeof useEditor> }) {
  const available = new Set(["Asia/Shanghai", "UTC", editor.zone, ...zones]);
  return (
    <>
      <label>
        活动时区
        <select value={editor.zone} onChange={(event) => editor.switchZone(event.target.value)}>
          {Array.from(available).map((zone) => (
            <option key={zone} value={zone}>
              {zone === "Asia/Shanghai" ? "上海 · 北京时间" : zone}
            </option>
          ))}
        </select>
      </label>
      <small>
        切换时区会换算下方时间，海报和活动资料仍用北京时间。首尾随活动时间，现场三段不能重叠。留出的空档显示为自由交流。
      </small>
    </>
  );
}

function Upgrade({ editor }: { editor: ReturnType<typeof useEditor> }) {
  return (
    <label className="org-check">
      <input
        type="checkbox"
        required
        checked={editor.confirmed}
        onChange={(e) => editor.confirm(e.target.checked)}
      />
      已核对原安排和新版五段，确认升级。原记录保留。
    </label>
  );
}

export function TimelineEditor(props: EditorProps) {
  const editor = useEditor(props);
  const { plan, close } = props;
  return (
    <form
      className="org-stack org-inputs"
      onSubmit={editor.submit}
      inert={editor.busy}
      aria-busy={editor.busy}
    >
      <ZoneSelect editor={editor} />
      {plan.upgrade_note && <p className="org-note">{plan.upgrade_note}</p>}
      {editor.fields.map((value, index) => (
        <EditPeriod
          key={index}
          index={index}
          value={value}
          change={(patch) => editor.change(index, patch)}
        />
      ))}
      {plan.legacy && <Upgrade editor={editor} />}
      {editor.stale && <p role="alert">时段刚有更新，请取消编辑后按最新安排重新修改。</p>}
      {editor.error && (
        <p className="ev-error" role="alert">
          {editor.error}
        </p>
      )}
      <div className="org-row">
        <button className="ev-primary" type="submit" disabled={editor.busy || editor.stale}>
          {editor.busy ? "正在保存…" : plan.legacy ? "确认升级并保存" : "保存时间线"}
        </button>
        <button type="button" className="ev-ghost" disabled={editor.busy} onClick={close}>
          取消编辑
        </button>
      </div>
    </form>
  );
}
