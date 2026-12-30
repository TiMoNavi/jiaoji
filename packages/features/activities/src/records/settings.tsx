"use client";
import { blockDefinition, RecordConfig } from "@jiaoji/schema";
import { useState } from "react";
import { Discard, useDraft } from "../manage/commands";
import { patchActivity } from "../manage/network";
import type { SettingsPage } from "../module-pages";
import { rules, type RecordActivity } from "./view";
import { Questions, Options } from "./questions";
import { ImageEditor } from "./image";

type Props = SettingsPage<RecordActivity>;
const icons = [
  ["地点", "M12 21s7-7 7-12a7 7 0 1 0-14 0c0 5 7 12 7 12zM10 9a2 2 0 1 0 4 0 2 2 0 1 0-4 0"],
  ["星星", "M12 3l3 6 6 1-4.5 4.5 1 6-5.5-3-5.5 3 1-6L3 10l6-1z"],
  ["书签", "M6 3h12v18l-6-4-6 4z"],
  ["对话", "M4 4h16v12H9l-5 4zM8 8h8M8 12h5"],
  ["日历", "M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M8 14h3M13 14h3"],
];

function useSettings(props: Props) {
  const { activity, eventId, run } = props;
  const form = useDraft(activity.config);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState("");
  function patch(change: Partial<RecordConfig>) {
    setError("");
    form.change({ ...form.draft, ...change });
  }
  async function save() {
    if (processing || form.stale || !form.changed) return;
    const parsed = RecordConfig.safeParse(form.draft);
    if (!parsed.success) {
      setError("请检查题目和选项。题目需有标题，选择题至少要有两个不同的选项，末尾不要留空行。");
      return;
    }
    if (await run(() => patchActivity(eventId, activity, { config: parsed.data }))) form.reset();
  }
  return {
    props,
    form,
    patch,
    save,
    processing,
    setProcessing,
    error,
    description: blockDefinition(activity.kind),
  };
}
type Editor = ReturnType<typeof useSettings>;

function IconPicker({ editor }: { editor: Editor }) {
  const { description, form, patch } = editor;
  const original = description.icon;
  return (
    <fieldset className="record-icons">
      <legend>入口图标</legend>
      {[["默认", original], ...icons].map(([label, path]) => (
        <button
          type="button"
          key={label}
          aria-pressed={(form.draft.icon ?? original) === path}
          onClick={() => patch({ icon: path === original ? undefined : path })}
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d={path} />
          </svg>
          {label}
        </button>
      ))}
    </fieldset>
  );
}

function Content({ editor }: { editor: Editor }) {
  const {
    description,
    props: { activity, eventId },
    form: { draft },
    patch,
    setProcessing,
  } = editor;
  const rule = rules(activity);
  const locked = !!activity.data.sealed;
  return (
    <>
      {locked && <p className="act-hint">已有提交，题目与内容已锁定。如需变更，请另加一份。</p>}
      <fieldset className="record-inputs" disabled={locked}>
        <Body editor={editor} />
        {description.settings.some((field) => field.key === "image") && (
          <ImageEditor
            {...{ activity, eventId }}
            image={draft.image}
            change={(image) => patch({ image })}
            pending={setProcessing}
          />
        )}
        {rule.fields === "questions" && (
          <Questions items={draft.questions} set={(questions) => patch({ questions })} />
        )}
        {rule.fields === "options" && (
          <Options options={draft.options} set={(options) => patch({ options })} />
        )}
      </fieldset>
    </>
  );
}

function Preferences({ editor }: { editor: Editor }) {
  const {
    form: { draft },
    description,
    patch,
    props: { activity },
  } = editor;
  const capacity = description.settings.find((field) => field.key === "capacity");
  return (
    <>
      {capacity && (
        <label className="record-field">
          {capacity.label}
          <input
            type="number"
            min={Math.max(1, activity.data.count ?? 0)}
            max={5000}
            step={1}
            value={draft.capacity ?? ""}
            onChange={(e) => patch({ capacity: e.target.value ? Number(e.target.value) : null })}
          />
          <small>
            {capacity.hint}，当前已占 {activity.data.count ?? 0} 个名额。
          </small>
        </label>
      )}
      {description.notifications.includes("activity_update") && (
        <section className="record-reminder">
          <Notice editor={editor} />
        </section>
      )}
    </>
  );
}

export function RecordSettings(props: Props) {
  const editor = useSettings(props);
  const { form, processing, error, description } = editor;
  return (
    <form
      className="record-stack"
      onSubmit={(event) => {
        event.preventDefault();
        void editor.save();
      }}
    >
      <p className="act-hint">{description.access.organizer}</p>
      <fieldset disabled={processing || props.busy} className="record-inputs">
        <IconPicker editor={editor} />
        <Content editor={editor} />
        <Preferences editor={editor} />
      </fieldset>
      {error && (
        <p role="alert" className="ac-error">
          {error}
        </p>
      )}
      {processing && <p role="status">正在处理配图…</p>}
      <div className="act-add">
        <button
          type="submit"
          className="ev-primary"
          disabled={processing || !form.changed || form.stale}
        >
          保存设置
        </button>
        {form.changed && !processing && <Discard stale={form.stale} reset={form.reset} />}
      </div>
    </form>
  );
}

function Body({ editor }: { editor: Editor }) {
  const {
    description,
    form: { draft },
    patch,
  } = editor;
  const body = description.settings.find((item) => item.key === "body");
  return (
    <>
      {" "}
      {body && (
        <label className="record-field">
          {body.label}
          <textarea
            value={draft.body ?? ""}
            required={body.required}
            maxLength={3000}
            rows={4}
            onChange={(event) => patch({ body: event.target.value })}
          />
          <small>{draft.body?.length ?? 0} / 3000 字，不要填写联系方式。</small>
        </label>
      )}
    </>
  );
}

function Notice({ editor }: { editor: Editor }) {
  const {
    form: { draft },
    patch,
    props: { clock, activity },
  } = editor;
  const timed = !!draft.opens_at && Date.parse(draft.opens_at) > clock.now;
  const closed = clock.ended || (!!draft.closes_at && Date.parse(draft.closes_at) <= clock.now);

  return (
    <>
      {" "}
      <label className="record-toggle">
        <input
          type="checkbox"
          checked={!!draft.notify}
          onChange={(e) => patch({ notify: e.target.checked })}
        />
        开放时发站内通知
      </label>
      <small>
        只在主办方将关闭的内容改为立即开放时通知已入场的人。同场每人每十分钟最多一次，不会定时补发。
      </small>
      {draft.notify && (closed || timed || clock.draft || activity.open) && (
        <small role="status">
          {closed
            ? "已截止，当前不能发送通知。"
            : timed
              ? "还没到开放时间，现在开放也不会发送通知。"
              : clock.draft
                ? "活动尚未发布，当前不能发送通知。"
                : "当前已经开放，保存设置不会再次发送通知。"}
        </small>
      )}
    </>
  );
}
