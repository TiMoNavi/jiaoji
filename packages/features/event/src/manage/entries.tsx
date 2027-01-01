"use client";

import { useEffect, useRef, useState } from "react";
import { CloudState, PropIcon, blockProp } from "@jiaoji/web-kit/sky";
import { errorText } from "@jiaoji/api-client";
import { blockDefinition, EntranceBaseline, type ActivityPresetStatus } from "@jiaoji/schema";
import type { EventEditorProps } from "./settings";
import {
  conflictingEntries,
  entryKey,
  entryVisibilityHint,
  gridChoices,
  moveEntry,
  type EntryActivity,
  type EntryChoice,
} from "./entries-model";
import { collision, reorder, saveEntries, type EntryEdit, type OrderDraft } from "./entries-save";
import { entryLabels } from "./timeline-options";
import { Widgets } from "./entries-widgets";
import "./entries.css";

type EntriesProps = EventEditorProps & {
  activities: readonly EntryActivity[];
  setup?: { data?: Pick<ActivityPresetStatus, "issues"> };
};
function useEntries({ event, activities, onChange, setup }: EntriesProps) {
  const [draft, setDraft] = useState<OrderDraft>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const settings = draft?.baseline ?? event.settings;
  const rows = gridChoices(settings, activities, draft?.order, setup?.data?.issues);
  const conflict = conflictingEntries(event.settings, activities);
  async function save(change: EntryEdit, baseline = EntranceBaseline.parse(event.settings)) {
    if (pending.current || conflict) return false;
    const request = new AbortController();
    pending.current = request;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]);
      const result = await saveEntries(event, activities, change, signal, baseline);
      if (request.signal.aborted) return false;
      onChange(result);
      if (change.order) setDraft(undefined);
      setNotice(change.order && !change.widgets ? "入口顺序已保存。" : "本场入口已更新。");
      return true;
    } catch (reason) {
      if (!request.signal.aborted) setError(errorText(reason));
      return false;
    } finally {
      pending.current = null;
      if (!request.signal.aborted) setSaving(false);
    }
  }
  function edit(value?: string[]) {
    setDraft(value ? reorder(event.settings, value, draft) : undefined);
    setNotice("");
    setError("");
  }
  return { rows, draft, edit, error: conflict ? collision : error, conflict, notice, save, saving };
}

type State = ReturnType<typeof useEntries>;
type ToggleProps = {
  label: string;
  hint: string;
  checked: boolean;
  disabled: boolean;
  toggle: () => void;
};
function Toggle({ label, hint, checked, disabled, toggle }: ToggleProps) {
  return (
    <div className="ap-switch-row">
      <div>
        <b>{label}</b>
        <small>{hint}</small>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={toggle}
        className="ap-switch"
      >
        <i />
      </button>
    </div>
  );
}

type RowProps = {
  row: EntryChoice;
  index: number;
  count: number;
  saving: boolean;
  move: (from: number, to: number) => void;
};
function entryStatus(row: EntryChoice) {
  if (row.preparation === "incomplete") return "待设置，参加者暂时看不到";
  if (row.preparation === "unknown") return "请核对设置";
  return row.open ? "已开放" : "未开放";
}
function MoveArrow({ up }: { up: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d={up ? "M12 20V4m-7 7 7-7 7 7" : "M12 4v16m-7-7 7 7 7-7"}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function EntryRow({ row, index, count, saving, move }: RowProps) {
  const block = blockDefinition(row.kind);
  const title = row.title || block.title;
  const disabled = (offset: number) => saving || index + offset < 0 || index + offset >= count;
  return (
    <li>
      <span className="entry-rank" data-open={row.open}>
        <PropIcon name={blockProp(row.kind)} />
        <span>{index + 1}</span>
      </span>
      <div>
        <b>{title}</b>
        <small>
          {block.title} · {entryStatus(row)}
        </small>
      </div>
      {[-1, 1].map((offset) => {
        const direction = offset < 0 ? "上移" : "下移";
        return (
          <button
            className="entry-move"
            key={offset}
            type="button"
            aria-label={direction + "第 " + (index + 1) + " 个入口，" + title}
            title={direction}
            aria-disabled={disabled(offset)}
            onClick={() => !disabled(offset) && move(index, index + offset)}
          >
            <MoveArrow up={offset < 0} />
          </button>
        );
      })}
    </li>
  );
}

function SaveOrder({
  save,
  saving,
  draft,
  edit,
  moved,
}: Pick<State, "save" | "saving" | "edit"> & { draft: OrderDraft; moved: string }) {
  return (
    <div className="org-row">
      <button
        type="button"
        className="ev-primary"
        disabled={saving}
        onClick={() => void save({ order: draft.order }, draft.baseline)}
      >
        保存顺序
      </button>
      <button type="button" className="ev-ghost" disabled={saving} onClick={() => edit()}>
        取消
      </button>
      <span role="status" className="org-muted">
        {moved}
      </span>
    </div>
  );
}

function Order(state: State) {
  const { rows, edit, draft, saving } = state;
  const [moved, announce] = useState("");
  const move = (from: number, to: number) => {
    edit(moveEntry(rows, from, to));
    announce(rows[from]!.title + "已移到第 " + (to + 1) + " 个位置。");
  };
  return (
    <>
      <div className="org-heading">
        <h3>入口顺序</h3>
        <small>{rows.filter((row) => row.open).length} 个已开放</small>
      </div>
      <p className="org-muted">
        {entryVisibilityHint}用箭头调整，保存后生效。超过 8 个时，前 7 个以外的入口收进“更多”。
      </p>
      {rows.length ? (
        <ol className="entry-order" aria-label="首页入口排序">
          {entryLabels(rows).map((row, index) => (
            <EntryRow
              key={entryKey(row)}
              row={{ ...row, title: row.caption }}
              index={index}
              count={rows.length}
              saving={saving}
              move={move}
            />
          ))}
        </ol>
      ) : (
        <CloudState compact>还没有入口，请先添加现场板块。</CloudState>
      )}
      {draft && <SaveOrder {...state} draft={draft} moved={moved} />}
    </>
  );
}

function EntryMessages({ state }: { state: State }) {
  return (
    <>
      {state.error && (
        <p role="alert" className="ev-error">
          {state.error}
        </p>
      )}
      {state.notice && (
        <p role="status" className="org-muted">
          {state.notice}
        </p>
      )}
    </>
  );
}
function EntryEditor(props: EntriesProps) {
  const state = useEntries(props);
  const { entrances } = props.event.settings;
  const blocked = state.saving || state.conflict;
  return (
    <section className="ap-card org-stack entry-editor" id="event-entries">
      <h2>活动主页入口</h2>
      <Toggle
        label="我的画像"
        hint="只调整本场入口，参加者仍可在“我的”管理自己的画像。"
        checked={entrances?.profile !== false}
        disabled={blocked}
        toggle={() => void state.save({ profile: entrances?.profile === false })}
      />
      <Toggle
        label="帮我找人"
        hint="关闭后本场不再推荐新朋友，已经建立的联系保留。"
        checked={entrances?.people !== false}
        disabled={blocked}
        toggle={() => void state.save({ people: entrances?.people === false })}
      />
      <Widgets
        settings={props.event.settings}
        activities={props.activities}
        disabled={blocked || !!state.draft}
        save={state.save}
      />
      {!state.conflict && <Order {...state} />}
      <EntryMessages state={state} />
    </section>
  );
}

export function Entries(props: EntriesProps) {
  return <EntryEditor key={props.event.id} {...props} />;
}
