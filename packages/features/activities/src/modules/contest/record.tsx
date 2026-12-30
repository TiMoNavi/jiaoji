import { useState } from "react";
import type { Contest } from "../../activity-types";
import { Discard, useDraft } from "../../manage/commands";
import { stageOf } from "../../activity-state";
import type { Settings } from "./settings";

type Saved = NonNullable<Contest["data"]["manual"]>[number];
export function recordFields(entry_id: string, row?: Saved) {
  return {
    entry_id,
    rank: row?.rank?.toString() ?? "",
    score: row?.score?.toString() ?? "",
    scoreline: row?.scoreline ?? "",
  };
}

export function recordInput(fields: ReturnType<typeof recordFields>): Saved | null {
  const { entry_id } = fields;
  const scoreline = fields.scoreline.trim();
  const rank = fields.rank.trim() ? Number(fields.rank) : undefined;
  const score = fields.score.trim() ? Number(fields.score) : undefined;
  if (!entry_id || (rank === undefined && score === undefined && !scoreline)) return null;
  if (rank !== undefined && (!Number.isInteger(rank) || rank < 1 || rank > 9999)) return null;
  if (score !== undefined && (!Number.isFinite(score) || score < 0 || score > 999999)) return null;
  if (scoreline && (scoreline.length > 20 || !/^\d{1,4}\s*[:：比-]\s*\d{1,4}$/u.test(scoreline)))
    return null;
  return {
    entry_id,
    ...(scoreline && { scoreline }),
    ...(rank !== undefined && { rank }),
    ...(score !== undefined && { score }),
  };
}

export function recordFor(data: Contest["data"], selection: string) {
  const current = data.entries.find((item) => item.id === selection) ?? data.entries[0];
  const selected = current?.id ?? "";
  const saved = data.manual?.find((row) => row.entry_id === selected);
  const fields = {
    ...recordFields(selected, saved),
    title: current?.title,
    by: current?.by,
    track: current?.track,
  };
  return { selected, saved, fields };
}
export function useRecord(data: Contest["data"]) {
  const [selection, select] = useState("");
  const { selected, saved, fields } = recordFor(data, selection);
  const form = useDraft(fields);
  return { ...form, saved, selected, select, input: recordInput(form.draft) };
}

function Fields({ record, busy }: { record: Settings["record"]; busy: boolean }) {
  const { draft, change } = record;
  return (
    <div className="act-form">
      <Scoreline record={record} busy={busy} />
      <label>
        得分
        <input
          type="number"
          min={0}
          max={999999}
          step="any"
          inputMode="decimal"
          value={draft.score}
          disabled={busy}
          onChange={(event) => change({ ...draft, score: event.target.value })}
        />
      </label>
      <label>
        名次
        <input
          type="number"
          min={1}
          max={9999}
          inputMode="numeric"
          value={draft.rank}
          disabled={busy}
          onChange={(event) => change({ ...draft, rank: event.target.value })}
        />
      </label>
    </div>
  );
}

function Controls({ settings, disabled }: { settings: Settings; disabled: boolean }) {
  const {
    record,
    act,
    props: { busy },
  } = settings;
  function clear() {
    if (window.confirm("清除这项已录入的成绩？"))
      void act("record", { entry_id: record.selected, clear: true });
  }
  return (
    <div className="act-add">
      <button
        type="submit"
        className="ev-primary"
        disabled={disabled || busy || !record.changed || !record.input || record.stale}
      >
        保存成绩
      </button>
      {record.changed && <Discard stale={record.stale} reset={record.reset} />}
      {!record.changed && record.saved && (
        <button
          type="button"
          className="ap-link ec-danger"
          disabled={disabled || busy}
          onClick={clear}
        >
          清除成绩
        </button>
      )}
      {record.changed && !record.input && (
        <small>至少填一项。比分如 62 比 57，得分不能为负，名次从 1 开始。</small>
      )}
    </div>
  );
}

export function RecordResult({ settings }: { settings: Settings }) {
  const { record, act, roster, ready } = settings;
  const { clock, busy, activity } = settings.props;
  const disabled = !ready || clock.draft || stageOf(activity, false, clock.now) !== "active";
  async function save() {
    if (disabled || busy || roster.changed) return;
    if (!record.changed || !record.input || record.stale) return;
    if (await act("record", record.input)) record.reset();
  }
  return (
    <form
      className="ec-stack"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <h4>录入成绩</h4>
      <small>
        同一赛道按得分从高到低排名。填过名次后，以手录名次为准。只录比分不会自动判定胜负。
      </small>
      {record.stale ? (
        <p role="alert">参赛者的资料或成绩已变化，未提交旧成绩。</p>
      ) : (
        <>
          <Selection settings={settings} />
          <Fields record={record} busy={disabled || busy || roster.changed} />
        </>
      )}
      {disabled && <small>活动发布、参赛来源和比赛开放后，可在比赛截止前录入。</small>}
      <Controls settings={settings} disabled={disabled || roster.changed} />
    </form>
  );
}
function Scoreline({ record, busy }: { record: Settings["record"]; busy: boolean }) {
  const { draft, change } = record;
  return (
    <label>
      比分
      <input
        value={draft.scoreline}
        placeholder="如 62 比 57"
        maxLength={20}
        disabled={busy}
        onChange={(event) => change({ ...draft, scoreline: event.target.value })}
      />
    </label>
  );
}
function Selection({ settings }: { settings: Settings }) {
  const {
    record,
    data,
    props: { busy },
  } = settings;
  return (
    <label>
      选择参赛者
      <select
        value={record.selected}
        disabled={busy || record.changed}
        onChange={(event) => record.select(event.target.value)}
      >
        {data.entries.map((row, index) => (
          <option key={row.id} value={row.id}>
            {index + 1} · {row.title}
            {row.by && " · " + row.by}
          </option>
        ))}
      </select>
    </label>
  );
}
