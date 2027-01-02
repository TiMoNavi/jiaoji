"use client";

import { missingForPublish } from "@jiaoji/schema";
import type { EventSuggestion, OwnedEvent } from "@jiaoji/schema";
import { Input, Label } from "./controls";
import { useState } from "react";
import { api, errorText } from "@jiaoji/api-client";
import { checkForm, previewInfo, toFormState } from "./form-state";
import { AdmissionPreview, rosterProblem, type EnrollmentSource } from "./enrollment-rules";
import type { FormState } from "./form-state";
import { PosterBackground, usePosterBackground } from "./poster-background";
import { Poster } from "./poster";
import {
  KINDS,
  TextField,
  EventTitle,
  DescriptionField,
  EventTime,
  EnrollmentFields,
  AdditionalFields,
} from "./form-fields";

type EventFormProps = EnrollmentSource & {
  onSaved: (event: OwnedEvent) => void;
};

function editorRules(source: EnrollmentSource, policy: FormState["join_policy"]) {
  const published = source.event?.status === "published";
  const blocked = rosterProblem(source, published);
  const saveProblem = policy === "roster" ? blocked : "";
  const publishProblem =
    source.event?.is_owner === false
      ? "请保存草稿，发布活动需要创建者本人确认。"
      : policy === "roster"
        ? rosterProblem(source, true)
        : "";
  return { published, blocked, saveProblem, publishProblem };
}

function useEventEditor(source: EnrollmentSource) {
  // 只保留本人正在改的字段，管理栏切换的报名方式不能被旧表单覆盖。
  const [changes, setChanges] = useState<Partial<FormState>>({});
  const form = { ...toFormState(source.event), ...changes };
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ text: "", failed: false });
  const background = usePosterBackground();
  const [createdId, setCreatedId] = useState<string>();

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setChanges((current) => ({ ...current, [key]: value }));
    setMessage({ text: "", failed: false });
  }
  return {
    form,
    setChanges,
    clearSaved: () => setChanges((current) => (current === changes ? {} : current)),
    set,
    busy,
    setBusy,
    message,
    setMessage,
    background,
    createdId,
    setCreatedId,
    ...editorRules(source, form.join_policy),
  };
}

type EventEditor = ReturnType<typeof useEventEditor>;

function checkSubmission(
  { form, published, saveProblem, publishProblem }: EventEditor,
  publish: boolean,
) {
  const blocked = publish ? publishProblem : saveProblem;
  if (blocked) return { edit: null, problem: blocked };
  const checked = checkForm(form);
  if (checked.edit && (publish || published)) {
    const missing = missingForPublish(previewInfo(form));
    if (missing.length) return { edit: null, problem: `还差：${missing.join("、")}` };
  }
  return checked;
}

async function saveEvent(
  editor: EventEditor,
  { event, onSaved }: EventFormProps,
  publish: boolean,
) {
  const { setMessage, setBusy, createdId, setCreatedId, background } = editor;
  if (editor.busy || background.processing) return;
  const { edit, problem } = checkSubmission(editor, publish);
  if (!edit) return setMessage({ text: problem, failed: true });
  setBusy(true);
  try {
    const id = event?.id ?? createdId;
    let saved = id
      ? await api<OwnedEvent>(`/events/${id}`, "PATCH", edit, AbortSignal.timeout(15000))
      : await api<OwnedEvent>("/events", "POST", edit, AbortSignal.timeout(15000));
    if (!id) setCreatedId(saved.id);
    saved = await background.save(saved);
    if (publish) {
      saved = await api<OwnedEvent>(
        `/events/${saved.id}/publish`,
        "POST",
        undefined,
        AbortSignal.timeout(15000),
      );
    }
    onSaved(saved);
    editor.clearSaved();
    setMessage({ text: publish ? "发布成功" : "已保存", failed: false });
  } catch (error) {
    setMessage({ text: errorText(error), failed: true });
  } finally {
    setBusy(false);
  }
}

function applySuggestion(editor: EventEditor, draft: EventSuggestion) {
  const { form, setChanges, setMessage } = editor;
  const kindLabel = (kind: FormState["kind"]) =>
    KINDS.find(([value]) => value === kind)?.[1] ?? "其他";
  const confirmation = [
    "确认把这份 AI 建议写入活动草稿吗？",
    `活动名称：${form.title || "（空）"} → ${draft.title}`,
    `活动类型：${kindLabel(form.kind)} → ${kindLabel(draft.kind)}`,
    "确认后仍可在表单里继续修改，发布前会再次由你确认。",
  ].join("\n");
  if (!window.confirm(confirmation)) return;
  setChanges((current) => ({
    ...current,
    title: draft.title,
    subtitle: draft.subtitle,
    keywords: draft.keywords.join(" "),
    description: draft.description,
    audience: draft.audience,
    kind: draft.kind,
  }));
  setMessage({ text: "草稿填好了。检查一下，再补上时间和地点", failed: false });
}

function SaveButtons({
  editor,
  save,
}: {
  editor: EventEditor;
  save: (publish: boolean) => Promise<void>;
}) {
  const { published, busy, background, saveProblem, publishProblem } = editor;
  const unavailable = busy || background.processing;
  return (
    <div className="ap-buttons">
      {!published && (
        <button
          type="button"
          className="ev-ghost"
          disabled={unavailable || !!saveProblem}
          onClick={() => save(false)}
        >
          保存草稿
        </button>
      )}
      <button
        type="submit"
        className="ev-primary"
        disabled={unavailable || !!(published ? saveProblem : publishProblem)}
      >
        {busy ? "保存中…" : published ? "保存修改" : "发布活动"}
      </button>
    </div>
  );
}

function PosterPreview({ editor, event }: { editor: EventEditor; event: OwnedEvent | null }) {
  const { form, background, busy } = editor;
  return (
    <aside className="ap-preview" aria-label="海报预览">
      <p className="ap-hint">海报预览</p>
      <div className="ap-poster">
        <Poster
          id="preview"
          eventId={event?.id}
          posterId={event?.settings.poster_id}
          preview={background.preview}
          info={previewInfo(form)}
          code={event?.code ?? null}
          // 有邀请码说明数据来自接口，这时一定在浏览器里
          url={event?.code ? `${window.location.origin}/e/${event.code}` : null}
        />
      </div>
      <PosterBackground
        background={background}
        hasImage={!!event?.settings.poster_id}
        disabled={busy}
      />
    </aside>
  );
}

function SaveMessage({ message }: Pick<EventEditor, "message">) {
  return (
    <>
      {message.text && (
        <p
          role={message.failed ? "alert" : "status"}
          className={message.failed ? "ev-error" : "ap-ok"}
        >
          {message.text}
        </p>
      )}
    </>
  );
}

export function EventForm(props: EventFormProps) {
  const editor = useEventEditor(props);
  const { form, set, published, message } = editor;
  const fields = { form, set };
  const save = (publish: boolean) => saveEvent(editor, props, publish);
  return (
    <div className="ap-editor">
      <form
        className="ap-card ap-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save(!published);
        }}
      >
        {!published && <AiDraft onDraft={(draft) => applySuggestion(editor, draft)} />}
        <EventTitle {...fields} />
        <DescriptionField {...fields} />
        <EventTime {...fields} />
        <TextField
          {...fields}
          label="地点"
          name="location"
          required
          maxLength={80}
          placeholder="例如：杭州 未来科技城"
        />
        <EnrollmentFields {...fields} blocked={editor.blocked} />
        <AdmissionPreview
          policy={form.join_policy}
          admits={props.roster?.overview?.admits !== false}
        />
        <AdditionalFields {...fields} />
        {!published && editor.publishProblem && <p className="ap-hint">{editor.publishProblem}</p>}
        <SaveMessage message={message} />
        <SaveButtons editor={editor} save={save} />
      </form>
      <PosterPreview editor={editor} event={props.event} />
    </div>
  );
}

type DraftProps = { onDraft: (draft: EventSuggestion) => void };
function useDraft({ onDraft }: DraftProps) {
  const [idea, setIdea] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run() {
    if (idea.trim().length < 2 || busy) return;
    setBusy(true);
    setError("");
    try {
      onDraft(await api<EventSuggestion>("/events/ai-draft", "POST", { idea }));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  return { idea, setIdea, busy, error, run };
}

/** 说一句话，让 AI 填名称、简介这些。只填表单，不会自动保存 */
function AiDraft({ onDraft }: { onDraft: (draft: EventSuggestion) => void }) {
  const { idea, setIdea, busy, error, run } = useDraft({ onDraft });
  return (
    <div className="ap-ai">
      <Label htmlFor="ai-idea">说一句话，让 AI 起草</Label>
      <div className="ap-ai-row">
        <Input
          id="ai-idea"
          value={idea}
          maxLength={500}
          placeholder="想在杭州办一场智能硬件黑客松"
          onChange={(e) => setIdea(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            void run();
          }}
        />
        <button type="button" className="ev-ghost" disabled={busy} onClick={run}>
          {busy ? "起草中…" : "起草"}
        </button>
      </div>
      <p className="ap-hint">会覆盖名称、副标题、关键词、简介和面向人群。时间和地点要自己填。</p>
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
    </div>
  );
}
