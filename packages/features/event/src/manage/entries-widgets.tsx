import { useState } from "react";
import {
  blockDefinition,
  widgetEntries,
  widgetIds,
  widgetId,
  type EventSettings,
  type EntranceBaseline,
  type EventEntrances,
  type WidgetEntry,
  type WidgetKind,
  type WidgetInstance,
} from "@jiaoji/schema";
import { reportRequestId as newEntryId } from "@jiaoji/web-kit/event/report-content";
import {
  editableWidget,
  newWidget,
  availableSources,
  changeWidget,
  startWidgetEdit,
  type WidgetDraft,
} from "./entries-widget-model";
import type { EntryActivity } from "./entries-model";

type Props = {
  settings: EventSettings;
  activities: readonly EntryActivity[];
  disabled: boolean;
  save: (change: EventEntrances, baseline: EntranceBaseline) => Promise<boolean>;
};
type Editor = {
  value: WidgetInstance;
  edit: (value: WidgetInstance) => void;
  sources?: WidgetEntry[];
};
type Draft = Editor & {
  disabled: boolean;
  original: WidgetDraft["original"];
  cancel: () => void;
  save: (deleting?: boolean) => void;
};

function Posting({ value, edit }: Editor) {
  const choices = blockDefinition(value.kind).integration;
  if (!choices?.posting) return null;
  return (
    <label>
      谁可以发帖
      <select
        value={value.posting ?? ""}
        onChange={(event) => {
          const rule = event.target.value;
          const posting = rule === "members" || rule === "organizer" ? rule : undefined;
          edit({ ...value, posting });
        }}
      >
        <option value="">跟随本场设置</option>
        <option value="members">所有成员</option>
        <option value="organizer">只有主办方</option>
      </select>
    </label>
  );
}

function Source({ value, edit, sources }: Editor) {
  if (!sources) return null;
  const selected = sources.find((item) => widgetId(item) === value.source_id);
  const source = blockDefinition(value.kind).integration?.dependsOn;
  return (
    <label>
      关联的{source && blockDefinition(source).title}
      <select
        required
        value={selected ? widgetId(selected) : ""}
        onChange={(event) => edit({ ...value, source_id: event.target.value })}
      >
        <option value="">请选择来源</option>
        {sources.map((item, index) => (
          <option key={widgetId(item)} value={widgetId(item)}>
            {index + 1} · {item.title}
            {item.open ? "" : "（已关闭）"}
          </option>
        ))}
      </select>
      {!sources.length ? (
        <small>请先添加来源入口。</small>
      ) : (
        !selected?.open && <small>只有关联的来源已开放，参加者才能打开这个入口。</small>
      )}
    </label>
  );
}

function Delete({ original, save }: Draft) {
  const [confirming, confirm] = useState(false);
  if (!original) return null;
  if (!confirming)
    return (
      <button className="entry-remove" type="button" onClick={() => confirm(true)}>
        删除
      </button>
    );
  return (
    <div className="entry-confirm">
      <p>
        删除第 {original.number} 个小组件「{original.title}
        」会一并清除这个入口的记录，无法恢复。只想暂时停用，可以关闭入口。
      </p>
      <div className="org-row">
        <button type="button" className="entry-remove" onClick={() => save(true)}>
          确认删除
        </button>
        <button type="button" className="ev-ghost" onClick={() => confirm(false)}>
          保留
        </button>
      </div>
    </div>
  );
}

function OpenField({ value, edit }: Editor) {
  return (
    <label className="entry-open">
      <input
        type="checkbox"
        checked={value.open}
        onChange={(event) => edit({ ...value, open: event.target.checked })}
      />
      向参加者开放
    </label>
  );
}

function WidgetFields(props: Draft) {
  const { value, edit, sources, disabled, original, cancel, save } = props;
  const missing = sources && !sources.some((item) => widgetId(item) === value.source_id);
  const label = (original ? "设置" : "添加") + blockDefinition(value.kind).title;
  return (
    <fieldset className="entry-widget-fields" disabled={disabled}>
      <legend>{label}</legend>
      <label>
        入口名称
        <input
          maxLength={30}
          value={value.title}
          onChange={(event) => edit({ ...value, title: event.target.value })}
        />
      </label>
      <Posting {...props} />
      <Source {...props} />
      <OpenField {...props} />
      <div className="org-row">
        <button
          type="button"
          className="ev-primary"
          disabled={!value.title.trim() || missing}
          onClick={() => save()}
        >
          {original ? "保存设置" : "确认添加"}
        </button>
        <button type="button" className="ev-ghost" onClick={cancel}>
          取消
        </button>
        <Delete {...props} />
      </div>
    </fieldset>
  );
}

function Add({ disabled, start }: { disabled: boolean; start: (kind: WidgetKind) => void }) {
  const [kind, pick] = useState<WidgetKind>(widgetIds[0]);
  return (
    <div className="org-row entry-widget-add">
      <select
        disabled={disabled}
        aria-label="小组件类型"
        value={kind}
        onChange={(event) => {
          const choice = widgetIds.find((item) => item === event.target.value);
          if (choice) pick(choice);
        }}
      >
        {widgetIds.map((item) => (
          <option key={item} value={item}>
            {blockDefinition(item).title}
          </option>
        ))}
      </select>
      <button className="ev-ghost" type="button" disabled={disabled} onClick={() => start(kind)}>
        添加小组件
      </button>
    </div>
  );
}

type CurrentProps = {
  entry: WidgetEntry;
  edit: Editor["edit"];
  settings: EventSettings;
  disabled: boolean;
  index: number;
};
function Current({ entry, edit, settings, disabled, index }: CurrentProps) {
  const value = editableWidget(settings, entry);
  const source = availableSources(settings, entry.kind)?.find(
    (item) => widgetId(item) === value.source_id,
  );
  const missing = value.source_id && !source;
  const status = missing
    ? "未连接，请在设置里选择来源"
    : entry.open
      ? "已开放"
      : value.open
        ? "未生效，请检查总开关或关联来源"
        : "已关闭";
  return (
    <div className="entry-widget">
      <div>
        <b>
          {index + 1} · {entry.title}
        </b>
        <small>
          {blockDefinition(entry.kind).title}
          {source && " · 来自" + source.title} · {status}
        </small>
      </div>
      <button
        className="ev-ghost"
        type="button"
        disabled={disabled}
        onClick={() => edit(value)}
        aria-label={"设置第" + (index + 1) + "个入口，" + entry.title}
      >
        设置
      </button>
    </div>
  );
}

function useWidgetEditor({ settings, activities, disabled, save }: Props) {
  const [draft, setDraft] = useState<WidgetDraft>();
  const value = draft?.value;
  const displayed = draft?.baseline ?? settings;
  const entries = widgetEntries(displayed);
  const edit = (value: WidgetInstance) => setDraft(startWidgetEdit(settings, value));
  async function submit(deleting = false) {
    if (!draft || disabled || (deleting && !draft.original)) return;
    const { value, baseline } = draft;
    const change = changeWidget(
      baseline,
      activities,
      { ...value, title: value.title.trim() },
      deleting,
    );
    if (await save(change, baseline)) setDraft(undefined);
  }
  const fields = draft && (
    <WidgetFields
      original={draft.original}
      disabled={disabled}
      sources={availableSources(displayed, draft.value.kind)}
      value={draft.value}
      edit={(next) => setDraft({ ...draft, value: next })}
      save={submit}
      cancel={() => setDraft(undefined)}
    />
  );
  return { value, edit, entries, adding: draft && !draft.original, fields, displayed };
}

export function Widgets(props: Props) {
  const { settings, disabled } = props;
  const { value, edit, entries, adding, fields, displayed } = useWidgetEditor(props);
  return (
    <div className="entry-widgets">
      <h3>小组件</h3>
      <p className="org-muted">
        同一种可以添加多次，各自保存记录。新增入口默认关闭，设置好后再开放。
      </p>
      {entries.map((entry, index) => (
        <div key={widgetId(entry)}>
          {widgetId(entry) === value?.id ? (
            fields
          ) : (
            <Current
              settings={displayed}
              entry={entry}
              index={index}
              edit={edit}
              disabled={disabled || !!value}
            />
          )}
        </div>
      ))}
      {adding ? (
        fields
      ) : (
        <Add
          disabled={disabled || !!value}
          start={(kind) => edit(newWidget(settings, kind, newEntryId()))}
        />
      )}
    </div>
  );
}
