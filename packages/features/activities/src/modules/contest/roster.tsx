import { newId } from "../../activity-api";
import { Discard, useDraft } from "../../manage/commands";
import type { Contest } from "../../activity-types";
import type { Settings } from "./settings";

type Row = NonNullable<Contest["config"]["entrants"]>[number];

export function useRoster({ config, data }: Contest) {
  const form = useDraft<Row[]>(config.entrants ?? []);
  const update = (row: Row) =>
    form.change(form.draft.map((item) => (item.id === row.id ? row : item)));
  const add = () => form.change([...form.draft, { id: newId(), title: "" }]);
  const remove = (id: string) => form.change(form.draft.filter((item) => item.id !== id));
  const locked = new Set(
    data.results?.filter((row) => row.votes || row.judged_by).map((row) => row.entry_id),
  );
  for (const item of data.manual ?? []) locked.add(item.entry_id);
  return { ...form, add, update, remove, locked };
}

type RowProps = { row: Row; settings: Settings; index: number };
function Entrant({ row, settings, index }: RowProps) {
  const { roster } = settings;
  const locked = roster.locked.has(row.id);
  const disabled = locked || settings.props.busy || settings.record.changed;
  return (
    <li>
      <div className="act-form">
        <label>
          参赛名称 {index + 1}
          <input
            maxLength={60}
            required
            disabled={disabled}
            value={row.title}
            onChange={(event) => roster.update({ ...row, title: event.target.value })}
          />
        </label>
        <label>
          补充说明（选填）
          <input
            maxLength={60}
            value={row.by ?? ""}
            disabled={disabled}
            aria-label={"参赛说明 " + (index + 1)}
            onChange={(event) => roster.update({ ...row, by: event.target.value })}
          />
        </label>
      </div>
      <Remove row={row} settings={settings} index={index} />
    </li>
  );
}

export function Roster({ settings }: { settings: Settings }) {
  const { config, roster, patch } = settings;
  async function save() {
    if (settings.props.busy || settings.record.changed || roster.stale || !roster.changed) return;
    if (await patch({ config: { ...config, entrants: roster.draft } })) roster.reset();
  }
  return (
    <form
      className="ec-stack"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <h4>参赛名单 · {roster.draft.length} 项</h4>
      <small>
        比赛开放后，本场成员可以看到名单。请勿填写联系方式。手录名单不关联账号，请提醒参赛者和评委自行回避。
      </small>
      <ul className="act-rows">
        {roster.draft.map((row, index) => (
          <Entrant key={row.id} row={row} index={index} settings={settings} />
        ))}
      </ul>
      <Changes settings={settings} />
    </form>
  );
}
function Remove({ row, settings, index }: RowProps) {
  const {
    roster,
    props: { busy },
  } = settings;
  if (roster.locked.has(row.id)) return <small>已有票分</small>;
  return (
    <button
      type="button"
      className="ap-link ec-danger"
      disabled={busy || settings.record.changed}
      aria-label={"移除参赛者 " + (index + 1)}
      onClick={() => roster.remove(row.id)}
    >
      移除
    </button>
  );
}

function Changes({ settings }: { settings: Settings }) {
  const {
    roster,
    record,
    props: { busy },
  } = settings;
  return (
    <div className="act-add">
      <button
        type="button"
        className="ev-ghost"
        onClick={roster.add}
        disabled={busy || record.changed || roster.draft.length >= 500}
      >
        添加参赛者
      </button>
      {roster.changed && (
        <>
          <button
            type="submit"
            className="ev-primary"
            disabled={busy || roster.stale || record.changed}
          >
            保存名单
          </button>
          <Discard stale={roster.stale} reset={roster.reset} />
        </>
      )}
    </div>
  );
}
