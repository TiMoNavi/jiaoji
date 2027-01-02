import type { EventPost, PostKind } from "@jiaoji/schema";
import { useEffect, useRef, useState } from "react";
import { errorText } from "@jiaoji/api-client";
import { uncertain } from "./plaza-api";
import { usePostImages, type Attachment } from "./post-attachments";
import { usePostDraft, writeDraft } from "./post-draft";
import { checkPost, savePost, type Submission } from "./post-write";

export type EditorProps = {
  eventId: string;
  instanceId?: string;
  organizer: boolean;
  post?: EventPost;
  kind?: PostKind;
  onClose: () => void;
  onSaved: (post: EventPost, created: boolean) => void;
};

function useEditorFields(props: EditorProps) {
  const draft = usePostDraft(props);
  const images = usePostImages(props.eventId, props.post, props.instanceId);
  const dialog = useRef<HTMLDialogElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Submission>();
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const locked = busy || draft.loading || !!pending;
  return {
    ...draft,
    ...images,
    editing: !!props.post,
    dialog,
    area,
    input,
    busy,
    setBusy,
    locked,
    pending,
    setPending,
    error,
    setError,
    dragging,
    setDragging,
  };
}

type EditorFields = ReturnType<typeof useEditorFields>;

function useEditorDialog({ dialog, area, body, loading }: EditorFields) {
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, [dialog]);
  useEffect(() => {
    if (!loading) area.current?.focus();
  }, [area, loading]);
  useEffect(() => {
    const element = area.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 360)}px`;
  }, [area, body]);
}

type Content = { files: Attachment[]; body: string; busy: boolean };
export function editorStatus(post: EventPost | undefined, { files, body, busy }: Content) {
  const ready = files.flatMap((item) =>
    item.image && item.status === "done" ? [item.image.id] : [],
  );
  const complete = ready.length === files.length;
  const failed = files.find((item) => item.status === "error");
  const changedImages = post && ready.join() !== post.images.map((image) => image.id).join();
  const hasContent = !!body.trim() || !!ready.length;
  const dirty = post
    ? body !== post.body || changedImages || !complete
    : !!body.trim() || !!files.length;
  const canSend = !busy && complete && hasContent && dirty;
  return { ready, failed, dirty, canSend };
}

function requestClose(fields: EditorFields, dirty: boolean) {
  const { busy, editing, dialog, draftUnavailable, files } = fields;
  if (busy) return;
  if (editing || draftUnavailable) {
    if (dirty && !window.confirm("这次修改不会保留，确定放弃吗？")) return;
  } else if (files.length && !window.confirm("关掉后图片不会保留，文字会留作草稿。关掉吗？"))
    return;
  dialog.current?.close();
}

function published(props: EditorProps, fields: EditorFields, post: EventPost) {
  if (!fields.dialog.current?.open) return;
  if (fields.key) writeDraft(fields.key, "", fields.kind);
  props.onSaved(post, !props.post);
  fields.dialog.current.close();
}

async function verify(props: EditorProps, fields: EditorFields, request: Submission) {
  fields.setPending(request);
  try {
    const saved = await checkPost(request);
    if (saved) return published(props, fields, saved);
    fields.setPending(undefined);
    fields.setError("刚才没有收到确认，重新查看也没找到这次内容。请核对后再试。");
  } catch (error) {
    fields.setError(uncertain(error) ? "暂时无法核对是否发出，请稍后再核对。" : errorText(error));
  }
}

async function submitPost(
  props: EditorProps,
  fields: EditorFields,
  status: ReturnType<typeof editorStatus>,
) {
  const { busy, body, kind, setBusy, setError, pending, loading } = fields;
  if (busy || loading || !status.canSend) return;
  setBusy(true);
  setError("");
  const request = pending ?? {
    eventId: props.eventId,
    instanceId: props.instanceId,
    original: props.post?.id,
    payload: { body: body.trim(), image_ids: status.ready, kind },
  };
  try {
    if (pending) return await verify(props, fields, pending);
    const saved = await savePost(request);
    published(props, fields, saved);
  } catch (failure) {
    if (uncertain(failure)) await verify(props, fields, request);
    else setError(errorText(failure));
  } finally {
    setBusy(false);
  }
}

export function usePostEditor(props: EditorProps) {
  const fields = useEditorFields(props);
  useEditorDialog(fields);
  const status = editorStatus(props.post, fields);
  function add(files: FileList | File[] | null) {
    if (fields.locked || !files?.length) return;
    fields.setError(fields.select(files));
    if (fields.input.current) fields.input.current.value = "";
  }
  return {
    ...fields,
    ...status,
    add,
    requestClose: () => requestClose(fields, status.dirty),
    submit: () => submitPost(props, fields, status),
  };
}
