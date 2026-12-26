"use client";

/**
 * 发帖和编辑：一个弹层，手机上是整屏，电脑上是居中的卡片。
 * - 正文加最多 4 张图；图片选中就压缩上传，支持多选、拖进来、粘贴。
 * - 新帖的正文会自动存成草稿（只存在这台设备的浏览器里），关掉再开还在，发出去就清掉。
 * - 主办方可以把新帖发成“公告”。编辑时可以改正文、加图、去图，发出去后帖子会显示“已编辑”。
 */
import type { EventPost, PostKind, UploadedImage } from "@jiaoji/schema";
import { useEffect, useRef, useState } from "react";
import { api, errorText } from "@jiaoji/api-client";
import { imageUrl, POST_BODY_MAX, POST_IMAGES_MAX, prepareImage, uploadImage } from "./plaza-api";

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

export function PostEditor({
  eventId,
  organizer,
  post,
  onClose,
  onSaved,
}: {
  eventId: string;
  organizer: boolean;
  /** 有就是编辑这条，没有就是发新帖 */
  post?: EventPost;
  onClose: () => void;
  onSaved: (post: EventPost, created: boolean) => void;
}) {
  const editing = !!post;
  const dialog = useRef<HTMLDialogElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const counter = useRef(0);
  const previews = useRef<string[]>([]);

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

  const uploading = files.some((item) => item.status === "uploading");
  const ready = files.filter((item) => item.status === "done" && item.image);
  const dirty = editing
    ? body !== post.body ||
      ready.map((item) => item.image!.id).join() !== post.images.map((image) => image.id).join()
    : body.trim().length > 0 || files.length > 0;
  const canSend =
    !busy && !uploading && (body.trim().length > 0 || ready.length > 0) && (!editing || dirty);

  function requestClose() {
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

  async function add(list: FileList | File[] | null) {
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

  async function submit() {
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

  const failed = files.find((item) => item.status === "error");

  return (
    <dialog
      ref={dialog}
      className="pz-editor"
      aria-label={editing ? "编辑帖子" : "发帖"}
      onClose={onClose}
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) {
          event.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(event) => event.currentTarget === event.target && setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        void add(event.dataTransfer.files);
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <header>
          <button type="button" className="pz-link" onClick={requestClose}>
            取消
          </button>
          <h2>{editing ? "编辑帖子" : kind === "announcement" ? "发公告" : "发帖"}</h2>
          <button type="submit" className="ev-primary" disabled={!canSend}>
            {busy ? "正在发…" : editing ? "保存" : "发布"}
          </button>
        </header>

        <div className="pz-editor-body" data-dragging={dragging || undefined}>
          {!editing && organizer && (
            <div className="ev-seg" role="group" aria-label="类型">
              <button type="button" aria-pressed={kind === "post"} onClick={() => setKind("post")}>
                普通帖子
              </button>
              <button
                type="button"
                aria-pressed={kind === "announcement"}
                onClick={() => setKind("announcement")}
              >
                公告
              </button>
            </div>
          )}
          {restored && <p className="pz-note">已恢复你上次没发出去的草稿。</p>}

          <label className="pz-sr" htmlFor="pz-editor-text">
            正文
          </label>
          <textarea
            id="pz-editor-text"
            ref={area}
            value={body}
            maxLength={POST_BODY_MAX}
            rows={4}
            placeholder={
              kind === "announcement"
                ? "写给所有人的通知：集合时间、地点变化、注意事项…"
                : "说点什么：打个招呼、问个问题、约个饭，或者晒一张照片"
            }
            onChange={(event) => setBody(event.target.value)}
            onPaste={(event) => {
              const images = Array.from(event.clipboardData.files).filter((file) =>
                file.type.startsWith("image/"),
              );
              if (images.length) {
                event.preventDefault();
                void add(images);
              }
            }}
          />

          {files.length > 0 && (
            <ul className="pz-attach" aria-label="图片">
              {files.map((item) => (
                <li key={item.key} data-status={item.status}>
                  <img src={item.preview} alt="" />
                  {item.status === "uploading" && <span className="pz-attach-state">上传中…</span>}
                  {item.status === "error" && (
                    <span className="pz-attach-state" title={item.message}>
                      失败
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label="去掉这张图"
                    onClick={() =>
                      setFiles((current) => current.filter((file) => file.key !== item.key))
                    }
                  >
                    ×
                  </button>
                </li>
              ))}
              {files.length < POST_IMAGES_MAX && (
                <li className="pz-attach-add">
                  <button
                    type="button"
                    aria-label="再加一张图"
                    onClick={() => input.current?.click()}
                  >
                    +
                  </button>
                </li>
              )}
            </ul>
          )}

          {failed?.message && (
            <p className="pz-error" role="alert">
              {failed.message}
            </p>
          )}
          {error && (
            <p className="pz-error" role="alert">
              {error}
            </p>
          )}
          {dragging && <p className="pz-drop">松手就加到帖子里</p>}
        </div>

        <footer>
          <input
            ref={input}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(event) => void add(event.target.files)}
          />
          <button
            type="button"
            className="ev-ghost"
            disabled={files.length >= POST_IMAGES_MAX}
            onClick={() => input.current?.click()}
          >
            加图片 {files.length > 0 && `${files.length}/${POST_IMAGES_MAX}`}
          </button>
          <span className="pz-count" aria-live="polite">
            {body.length}/{POST_BODY_MAX}
          </span>
        </footer>
      </form>
    </dialog>
  );
}
