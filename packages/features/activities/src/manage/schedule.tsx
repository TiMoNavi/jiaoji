import type { ScheduleItem } from "@jiaoji/schema";
import { useState } from "react";
import { clockText, newId } from "../activity-api";
import { api } from "@jiaoji/api-client";
import { isoValue, localValue } from "./time";
import type { Run, Schedule } from "../activity-types";

const EMPTY = { title: "", starts_at: "", ends_at: "", track: "", location: "", speaker: "" };
type Draft = typeof EMPTY;
type ScheduleProps = {
  eventId: string;
  activity: Schedule;
  run: Run;
  busy: boolean;
};

function toScheduleItem(draft: Draft, old: ScheduleItem | undefined) {
  const item: ScheduleItem = {
    id: old?.id ?? newId(),
    title: draft.title.trim(),
    starts_at: isoValue(draft.starts_at)!,
    ends_at: isoValue(draft.ends_at),
    track: draft.track.trim(),
    location: draft.location.trim(),
    speaker: draft.speaker.trim(),
    description: old?.description ?? "",
  };
  return item;
}

function useScheduleEditor({ activity, eventId, run, busy }: ScheduleProps) {
  const [draft, setDraft] = useState(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
  const items = [...activity.config.items].sort(
    (a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at),
  );
  const save = (next: ScheduleItem[]) =>
    run(() =>
      api(`/events/${eventId}/activities/${activity.id}`, "PATCH", {
        version: activity.version,
        config: { items: next },
      }),
    );

  function reset() {
    setDraft(EMPTY);
    setEditing(null);
  }

  async function submit() {
    const old = items.find((item) => item.id === editing);
    const item = toScheduleItem(draft, old);
    const others = activity.config.items.filter((other) => other.id !== item.id);
    if (await save([...others, item])) reset();
  }
  function edit(item: ScheduleItem) {
    setEditing(item.id);
    setDraft({
      title: item.title,
      starts_at: localValue(item.starts_at),
      ends_at: localValue(item.ends_at),
      track: item.track,
      location: item.location,
      speaker: item.speaker,
    });
  }
  return { activity, items, draft, setDraft, busy, editing, reset, submit, edit, save };
}
type Editor = ReturnType<typeof useScheduleEditor>;

function renderSession(item: ScheduleItem, { activity, busy, save, edit }: Editor) {
  return (
    <li key={item.id}>
      <span>
        {new Date(item.starts_at).getMonth() + 1}/{new Date(item.starts_at).getDate()}{" "}
        {clockText(item.starts_at)} {item.title}
        {item.track && <small>（{item.track}）</small>}
      </span>
      <span>
        <button type="button" className="ap-link" onClick={() => edit(item)}>
          改
        </button>
        <button
          type="button"
          className="ap-link"
          disabled={busy}
          onClick={() => void save(activity.config.items.filter((o) => o.id !== item.id))}
        >
          删
        </button>
      </span>
    </li>
  );
}

function renderEditor({ draft, setDraft, busy, editing, reset, submit }: Editor) {
  const field = fieldFor(draft, setDraft);
  return (
    <form
      className="act-form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {field("title", "环节名称")}
      {field("starts_at", "开始", "datetime-local")}
      {field("ends_at", "结束（可不填）", "datetime-local")}
      {field("track", "会场（多会场时填）", "text", 30)}
      {field("location", "地点")}
      {field("speaker", "主讲人")}
      <div>
        <button
          type="submit"
          className="ev-primary"
          disabled={busy || !draft.title.trim() || !draft.starts_at}
        >
          {editing ? "保存环节" : "添加环节"}
        </button>
        {editing && (
          <button type="button" className="ev-ghost" onClick={reset}>
            取消
          </button>
        )}
      </div>
    </form>
  );
}

function fieldFor(draft: Draft, setDraft: (value: Draft) => void) {
  const field = (name: keyof typeof EMPTY, label: string, type = "text", max = 60) => (
    <label>
      <span>{label}</span>
      <input
        type={type}
        maxLength={max}
        value={draft[name]}
        onChange={(event) => setDraft({ ...draft, [name]: event.target.value })}
      />
    </label>
  );
  return field;
}

export function ScheduleEditor(props: ScheduleProps) {
  const editor = useScheduleEditor(props);
  return (
    <>
      <ul className="act-rows">{editor.items.map((item) => renderSession(item, editor))}</ul>
      {renderEditor(editor)}
    </>
  );
}
