import type { Board } from "../activity-types";
import { useState, type FormEvent } from "react";
import { EntryFiles, useEntryFiles } from "../activity-files";
import { useAct, closed, deadline } from "./actions";

type BoardProps = {
  eventId: string;
  activity: Board;
  onChange: () => Promise<unknown>;
};
type Project = Board["data"]["entries"][number];

function useBoard({ eventId, activity, onChange }: BoardProps) {
  const { act, busy, alert } = useAct(eventId, activity.id, onChange);
  const [editing, setEditing] = useState(false);
  const { entries, by_team } = activity.data;
  const mine = entries.find((entry) => entry.mine);
  const attached = useEntryFiles(eventId, activity.id, entries.length);
  const locked = closed(activity.open, activity.config.closes_at);
  return {
    activity,
    act,
    busy,
    alert,
    editing,
    setEditing,
    entries,
    by_team,
    mine,
    attached,
    locked,
  };
}
type BoardState = ReturnType<typeof useBoard>;

export function BoardBlock(props: BoardProps) {
  const state = useBoard(props);
  const { activity, entries, by_team, alert, locked, editing, mine, setEditing } = state;
  return (
    <div className="act-card">
      <h2>{activity.title}</h2>
      <p className="act-hint">
        {by_team ? "按队伍提交，队里任何人都能修改。" : "每人提交一个项目。"}
        本场成员都能看到。{deadline(activity.config.closes_at)}
      </p>
      {!locked && !editing && (
        <div className="act-add">
          <button type="button" className="ev-primary" onClick={() => setEditing(true)}>
            {mine ? "修改我的项目" : "提交项目"}
          </button>
        </div>
      )}
      {editing && !locked && renderProjectForm(state)}
      {entries.length === 0 && <p>还没有项目。</p>}
      {entries.map((entry) => renderProject(entry, state))}
      {alert}
    </div>
  );
}

function renderProjectForm({ mine, busy, setEditing, act }: BoardState) {
  return (
    <EntryForm
      initial={mine}
      busy={busy}
      onCancel={() => setEditing(false)}
      onSubmit={async (fields) => {
        if (await act("submit", fields)) setEditing(false);
      }}
    />
  );
}

function renderProject(entry: Project, state: BoardState) {
  const { attached, locked } = state;
  return (
    <section key={entry.id} className="act-team" data-mine={entry.mine || undefined}>
      <b>{entry.title}</b>
      <p className="act-hint">
        {entry.by}
        {entry.team_id && `（${entry.members.map((m) => m.display_name).join("、")}）`}
      </p>
      {entry.summary && <p>{entry.summary}</p>}
      <EntryFiles
        base={attached.base}
        entryId={entry.id}
        files={attached.files.filter((file) => file.entry_id === entry.id)}
        canUpload={entry.mine && !locked}
        onChange={attached.load}
      />
      <div className="act-add">
        {entry.url && (
          <a className="ap-link" href={entry.url} target="_blank" rel="noopener noreferrer">
            打开链接
          </a>
        )}
        {entry.mine && !locked && renderRemove(entry, state)}
      </div>
    </section>
  );
}

function renderRemove(entry: Project, { busy, act }: BoardState) {
  return (
    <button
      type="button"
      className="ap-link"
      disabled={busy}
      onClick={() => {
        if (window.confirm(`撤回“${entry.title}”？`)) {
          void act("remove", { entry_id: entry.id });
        }
      }}
    >
      撤回
    </button>
  );
}

type Fields = { title: string; summary: string; url: string };
type EntryFormProps = {
  initial?: Fields;
  busy: boolean;
  onSubmit: (fields: Fields) => Promise<void>;
  onCancel: () => void;
};
function EntryForm({ initial, busy, onSubmit, onCancel }: EntryFormProps) {
  const [fields, setFields] = useState<Fields>({
    title: initial?.title ?? "",
    summary: initial?.summary ?? "",
    url: initial?.url ?? "",
  });
  const input = (key: keyof Fields, label: string, max: number) =>
    renderField(fields, setFields, key, label, max);
  return (
    <form
      className="act-form"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void onSubmit({ ...fields, url: fields.url.trim() });
      }}
    >
      {input("title", "项目名称", 40)}
      {input("summary", "一段说明", 500)}
      {input("url", "链接（http 开头，可不填）", 300)}
      <div>
        <button type="submit" className="ev-primary" disabled={busy || !fields.title.trim()}>
          提交
        </button>
        <button type="button" className="ev-ghost" onClick={onCancel}>
          取消
        </button>
      </div>
    </form>
  );
}

function renderField(
  fields: Fields,
  setFields: (values: Fields) => void,
  key: keyof Fields,
  label: string,
  max: number,
) {
  return (
    <label>
      <span>{label}</span>
      <input
        value={fields[key]}
        maxLength={max}
        onChange={(e) => setFields({ ...fields, [key]: e.target.value })}
      />
    </label>
  );
}
