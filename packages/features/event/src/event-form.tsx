"use client";

import { missingForPublish } from "@jiaoji/schema";
import type { EventSuggestion, OwnedEvent } from "@jiaoji/schema";
import { Input, Label } from "./controls";
import { useState } from "react";
import { api, errorText } from "@jiaoji/api-client";
import { checkForm, previewInfo, toFormState } from "./form-state";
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

type EventFormProps = {
  event: OwnedEvent | null;
  onSaved: (event: OwnedEvent) => void;
};

function useEventEditor(event: OwnedEvent | null) {
  const [form, setForm] = useState<FormState>(() => toFormState(event));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ text: "", failed: false });
  const background = usePosterBackground();
  const [createdId, setCreatedId] = useState<string>();
  const published = event?.status === "published";

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setMessage({ text: "", failed: false });
  }
  return {
    form,
    setForm,
    set,
    busy,
    setBusy,
    message,
    setMessage,
    background,
    createdId,
    setCreatedId,
    published,
  };
}

type EventEditor = ReturnType<typeof useEventEditor>;

async function saveEvent(
  editor: EventEditor,
  { event, onSaved }: EventFormProps,
  publish: boolean,
) {
  const { form, setMessage, published, setBusy, createdId, setCreatedId, background } = editor;
  const { edit, problem } = checkForm(form);
  if (!edit) return setMessage({ text: problem, failed: true });
  if (publish || published) {
    const missing = missingForPublish(previewInfo(form));
    if (missing.length) {
      return setMessage({ text: `还差：${missing.join("、")}`, failed: true });
    }
  }
  setBusy(true);
  try {
    const id = event?.id ?? createdId;
    let saved = id
      ? await api<OwnedEvent>(`/events/${id}`, "PATCH", edit)
      : await api<OwnedEvent>("/events", "POST", edit);
    if (!id) setCreatedId(saved.id);
    saved = await background.save(saved);
    if (publish) {
      saved = await api<OwnedEvent>(`/events/${saved.id}/publish`, "POST");
    }
    onSaved(saved);
    setMessage({ text: publish ? "发布成功" : "已保存", failed: false });
  } catch (error) {
    setMessage({ text: errorText(error), failed: true });
  } finally {
    setBusy(false);
  }
}

function applySuggestion(editor: EventEditor, draft: EventSuggestion) {
  const { form, setForm, setMessage } = editor;
  const kindLabel = (kind: FormState["kind"]) =>
    KINDS.find(([value]) => value === kind)?.[1] ?? "其他";
  const confirmation = [
    "确认把这份 AI 建议写入活动草稿吗？",
    `活动名称：${form.title || "（空）"} → ${draft.title}`,
    `活动类型：${kindLabel(form.kind)} → ${kindLabel(draft.kind)}`,
    "确认后仍可在表单里继续修改，发布前会再次由你确认。",
  ].join("\n");
  if (!window.confirm(confirmation)) return;
  setForm((current) => ({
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
  const { published, busy, background } = editor;
  return (
    <div className="ap-buttons">
      {!published && (
        <button
          type="button"
          className="ev-ghost"
          disabled={busy || background.processing}
          onClick={() => save(false)}
        >
          保存草稿
        </button>
      )}
      <button type="submit" className="ev-primary" disabled={busy || background.processing}>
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
  const editor = useEventEditor(props.event);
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
        <EnrollmentFields {...fields} />
        <AdditionalFields {...fields} />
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
