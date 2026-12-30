"use client";

import { useId } from "react";
import { missingForPublish, type OwnedEvent } from "@jiaoji/schema";
import { previewInfo, timingChange } from "./form-state";
import { AdmissionPreview } from "./enrollment-rules";
import { PosterBackground } from "./poster-background";
import { Poster } from "./poster";
import {
  TextField,
  EventTitle,
  DescriptionField,
  EventTime,
  EnrollmentFields,
  HeadCount,
  AdditionalFields,
} from "./form-fields";
import { type EventEditor, type EventFormProps, useEventEditor } from "./create-event/editor";
import { TemplatePicker } from "./create-event/template-picker";
import { Suggestion } from "./create-event/suggestion";
import "./create-event/editor.css";

type SectionProps = {
  editor: EventEditor;
  event: OwnedEvent | null;
};

function SaveSteps() {
  return (
    <ol className="host-steps" aria-label="办活动的步骤">
      <li aria-current="step">
        <b>1</b>保存草稿
      </li>
      <li>
        <b>2</b>准备现场
      </li>
      <li>
        <b>3</b>本人发布
      </li>
    </ol>
  );
}

function TimingChange({ event, editor }: SectionProps) {
  const change = timingChange(event, editor.form);
  if (!change || !event) return null;
  return (
    <label key={change + event.member_count} className="host-consent">
      <input type="checkbox" required />
      我确认{change}。当前和后续步骤的时间会受影响，{event.member_count} 位参加者会看到更新。
    </label>
  );
}

function Basics({ editor, event }: SectionProps) {
  const fields = { form: editor.form, set: editor.set };
  return (
    <section className="host-group">
      <h2>活动信息</h2>
      <EventTitle {...fields} />
      <DescriptionField {...fields} />
      <EventTime {...fields} />
      <TimingChange editor={editor} event={event} />
      <p className="ap-hint">
        {editor.form.untimed
          ? "活动发布后就能参加。由你在管理页切换步骤和结束活动。"
          : "按北京时间填写。保存草稿时可以先留空。"}
      </p>
      <TextField
        {...fields}
        label="地点"
        name="location"
        required
        maxLength={80}
        placeholder="例如：杭州 未来科技城"
      />
      <AdditionalFields {...fields} />
    </section>
  );
}

function Admissions({ editor, admits }: { editor: EventEditor; admits: boolean }) {
  const { form, set, blocked, admitting } = editor;
  return (
    <section className="host-group">
      <h2>报名和名额</h2>
      <EnrollmentFields form={form} set={set} blocked={blocked} />
      {admitting > 0 && (
        <label key={admitting} className="host-consent">
          <input type="checkbox" required />
          我知道改为直接加入后，现有 {admitting} 份申请中符合条件的人会按剩余名额自动入场。
        </label>
      )}
      <HeadCount form={form} set={set} />
      <AdmissionPreview policy={form.join_policy} admits={admits} />
      {!editor.published && editor.publishProblem && !editor.saveProblem && (
        <p className="host-note">{editor.publishProblem}</p>
      )}
    </section>
  );
}

function ManagementStep({ event }: { event: OwnedEvent | null }) {
  if (event) {
    return (
      <p className="host-note">
        保存修改后，可以继续设置
        <a href="#event-questions">报名题</a>和<a href="#event-activities">现场板块</a>。
      </p>
    );
  }
  return (
    <p className="host-note">
      草稿仅管理者可见。保存后可设置报名题、导入名单、补全或关闭板块。
      创建者本人发布后才能分享海报和二维码。
    </p>
  );
}

function PosterPreview({ editor, event, id }: SectionProps & { id: string }) {
  const { form, background, busy } = editor;
  const info = previewInfo(form);
  const missing = missingForPublish(info);
  const url =
    event?.code && typeof window !== "undefined"
      ? `${window.location.origin}/e/${event.code}`
      : null;
  return (
    <aside className="ap-preview host-preview" id={id} aria-label="海报预览" tabIndex={-1}>
      <strong>海报预览</strong>
      <div className="ap-poster">
        <Poster
          id="preview"
          eventId={event?.id}
          posterId={event?.settings.poster_id}
          preview={background.preview}
          info={info}
          code={event?.code ?? null}
          url={url}
        />
      </div>
      <PosterBackground
        background={background}
        hasImage={!!event?.settings.poster_id}
        disabled={busy}
      />
      <p className="ap-hint">
        {missing.length > 0 ? `还缺${missing.join("、")}。` : "海报信息已填好，请核对。"}
      </p>
    </aside>
  );
}

function SaveBar({ editor, previewId }: { editor: EventEditor; previewId: string }) {
  const { published, busy, background, saveProblem, message } = editor;
  const problem = saveProblem || (message.failed ? message.text : "");
  return (
    <footer className="ap-buttons host-save">
      {problem && (
        <p className="ev-error" role="alert">
          {problem}
        </p>
      )}
      {!problem && message.text && (
        <p className="ap-ok" role="status">
          {message.text}
        </p>
      )}
      <a className="ev-ghost" href={`#${previewId}`}>
        看海报
      </a>
      <button
        type="submit"
        className="ev-primary"
        disabled={busy || background.processing || !!saveProblem}
      >
        {busy ? "保存中…" : published ? "保存修改" : "保存草稿"}
      </button>
    </footer>
  );
}

function Editor(props: EventFormProps) {
  const editor = useEventEditor(props);
  const previewId = useId();
  return (
    <form
      className="ap-form host-editor"
      onSubmit={(e) => {
        e.preventDefault();
        void editor.save();
      }}
    >
      {!props.event && <SaveSteps />}
      <div className="ap-editor host-layout">
        <fieldset className="ap-card host-fields" disabled={editor.busy}>
          {!props.event && <TemplatePicker editor={editor} />}
          {!editor.published && <Suggestion editor={editor} creating={!props.event} />}
          <Basics editor={editor} event={props.event} />
          <Admissions editor={editor} admits={props.roster?.overview?.admits !== false} />
          <ManagementStep event={props.event} />
        </fieldset>
        <PosterPreview editor={editor} event={props.event} id={previewId} />
      </div>
      <SaveBar editor={editor} previewId={previewId} />
    </form>
  );
}

export function EventForm(props: EventFormProps) {
  return <Editor key={props.event?.id ?? "new"} {...props} />;
}
