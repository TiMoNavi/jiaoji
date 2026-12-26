import type { EventPost, PostKind, UploadedImage } from "@jiaoji/schema";
import { useEffect, useRef, useState } from "react";
import { api, errorText } from "@jiaoji/api-client";
import { imageUrl, POST_IMAGES_MAX, prepareImage, uploadImage } from "./plaza-api";

type Attachment = {
  key: number;
  preview: string;
  status: "uploading" | "done" | "error";
  image?: UploadedImage;
  message?: string;
};

const draftKey = (eventId: string) => `jiaoji:event-draft:${eventId}`;

function readDraft(eventId: string): { body: string; kind: PostKind } | null {
  try {
    const raw = window.localStorage.getItem(draftKey(eventId));
    const value = raw ? (JSON.parse(raw) as { body?: unknown; kind?: unknown }) : null;
    if (!value || typeof value.body !== "string" || !value.body.trim()) return null;
    return { body: value.body, kind: value.kind === "announcement" ? "announcement" : "post" };
  } catch {
    return null;
  }
}

export type EditorProps = {
  eventId: string;
  organizer: boolean;
  /** 有就是编辑这条，没有就是发新帖 */
  post?: EventPost;
  onClose: () => void;
  onSaved: (post: EventPost, created: boolean) => void;
};

function useEditorControls() {
  const dialog = useRef<HTMLDialogElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const counter = useRef(0);
  const previews = useRef<string[]>([]);
  return { dialog, area, input, counter, previews };
}

function useEditorFields({ eventId, post }: EditorProps) {
  const editing = !!post;
  const controls = useEditorControls();
  const { counter } = controls;

  const [restored, setRestored] = useState(false);
  const [body, setBody] = useState(post?.body ?? "");
  const [kind, setKind] = useState<PostKind>(post?.kind ?? "post");
  const [files, setFiles] = useState<Attachment[]>(() =>
    (post?.images ?? []).map((image) => ({
      key: (counter.current += 1),
      preview: imageUrl(eventId, image.id),
      status: "done" as const,
      image,
    })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  return {
    editing,
    ...controls,
    restored,
    setRestored,
    body,
    setBody,
    kind,
    setKind,
    files,
    setFiles,
    busy,
    setBusy,
    error,
    setError,
    dragging,
    setDragging,
  };
}

type EditorFields = ReturnType<typeof useEditorFields>;
function useDraftRecovery({ eventId, organizer }: EditorProps, fields: EditorFields) {
  const { editing, dialog, area, previews, setBody, setKind, setRestored } = fields;
  // 打开弹层；新帖恢复上次没发出去的草稿
  useEffect(() => {
    dialog.current?.showModal();
    if (!editing) {
      const draft = readDraft(eventId);
      if (draft) {
        setBody(draft.body);
        if (organizer) setKind(draft.kind);
        setRestored(true);
      }
    }
    area.current?.focus();
    const urls = previews.current;
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [editing, eventId, organizer]);
}

function useDraftAutosave(eventId: string, { body, kind, editing, area }: EditorFields) {
  // 新帖的草稿：停手半秒后存，清空就删
  useEffect(() => {
    if (editing) return;
    const timer = window.setTimeout(() => {
      try {
        if (body.trim())
          window.localStorage.setItem(draftKey(eventId), JSON.stringify({ body, kind }));
        else window.localStorage.removeItem(draftKey(eventId));
      } catch {
        /* 浏览器不让存就算了 */
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [body, kind, editing, eventId]);

  // 输入框随内容长高
  useEffect(() => {
    const element = area.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 360)}px`;
  }, [body]);
}

function editorStatus(post: EventPost | undefined, { files, body, busy }: EditorFields) {
  const editing = !!post;
  const uploading = files.some((item) => item.status === "uploading");
  const ready = files.filter((item) => item.status === "done" && item.image);
  const dirty = editing
    ? body !== post.body ||
      ready.map((item) => item.image!.id).join() !== post.images.map((image) => image.id).join()
    : body.trim().length > 0 || files.length > 0;
  const canSend =
    !busy && !uploading && (body.trim().length > 0 || ready.length > 0) && (!editing || dirty);
  const failed = files.find((item) => item.status === "error");
  return { ready, dirty, canSend, failed };
}

function requestClose({ editing, dialog, files }: EditorFields, dirty: boolean) {
  // 新帖的文字已经存成草稿；有图或在编辑时关掉会丢，先问一句
  const losing = editing ? dirty : files.length > 0;
  if (
    losing &&
    !window.confirm(
      editing ? "放弃这次修改？" : "关掉后已选的图片不会保留，文字会留作草稿。关掉吗？",
    )
  )
    return;
  dialog.current?.close();
}

async function addImages(eventId: string, fields: EditorFields, list: FileList | File[] | null) {
  const { input, files, counter, previews, setFiles, setError } = fields;
  const picked = Array.from(list ?? []).filter((file) => file.type.startsWith("image/"));
  if (!picked.length) return;
  setError("");
  const room = POST_IMAGES_MAX - files.length;
  if (room <= 0) return setError(`一条帖子最多 ${POST_IMAGES_MAX} 张图`);
  if (picked.length > room) setError(`最多 ${POST_IMAGES_MAX} 张图，多出来的没有加`);
  for (const file of picked.slice(0, room)) {
    const key = (counter.current += 1);
    const preview = URL.createObjectURL(file);
    previews.current.push(preview);
    setFiles((current) => [...current, { key, preview, status: "uploading" }]);
    try {
      const image = await uploadImage(eventId, await prepareImage(file));
      setFiles((current) =>
        current.map((item) => (item.key === key ? { ...item, status: "done", image } : item)),
      );
    } catch (failure) {
      setFiles((current) =>
        current.map((item) =>
          item.key === key ? { ...item, status: "error", message: errorText(failure) } : item,
        ),
      );
    }
  }
  if (input.current) input.current.value = "";
}

async function submitPost(
  { eventId, post, onSaved }: EditorProps,
  fields: EditorFields,
  status: ReturnType<typeof editorStatus>,
) {
  const { dialog, body, kind, setBusy, setError } = fields;
  const { canSend, ready } = status;
  const editing = !!post;
  if (!canSend) return;
  setBusy(true);
  setError("");
  try {
    const payload = { body: body.trim(), image_ids: ready.map((item) => item.image!.id) };
    const saved = editing
      ? await api<EventPost>(`/events/${eventId}/posts/${post.id}`, "PATCH", payload)
      : await api<EventPost>(`/events/${eventId}/posts`, "POST", { ...payload, kind });
    if (!editing) {
      try {
        window.localStorage.removeItem(draftKey(eventId));
      } catch {
        /* 忽略 */
      }
    }
    onSaved(saved, !editing);
    dialog.current?.close();
  } catch (failure) {
    setError(errorText(failure));
    setBusy(false);
  }
}

export function usePostEditor(props: EditorProps) {
  const fields = useEditorFields(props);
  useDraftRecovery(props, fields);
  useDraftAutosave(props.eventId, fields);
  const status = editorStatus(props.post, fields);
  return {
    ...fields,
    ...status,
    requestClose: () => requestClose(fields, status.dirty),
    add: (list: FileList | File[] | null) => addImages(props.eventId, fields, list),
    submit: () => submitPost(props, fields, status),
  };
}
