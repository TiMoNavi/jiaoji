"use client";

/**
 * 发帖和编辑：一个弹层，手机上是整屏，电脑上是居中的卡片。
 * - 正文加最多 4 张图；图片选中就压缩上传，支持多选、拖进来、粘贴。
 * - 新帖的正文会自动存成草稿（只存在这台设备的浏览器里），关掉再开还在，发出去就清掉。
 * - 主办方可以把新帖发成“公告”。编辑时可以改正文、加图、去图，发出去后帖子会显示“已编辑”。
 */
import { Cloud, CloudState, PropIcon } from "@jiaoji/web-kit/sky";
import { POST_BODY_MAX, POST_IMAGES_MAX } from "./plaza-api";
import { usePostEditor, type EditorProps } from "./post-editor-state";

type Editor = ReturnType<typeof usePostEditor>;
type EditorPanel = { editor: Editor };

function EditorHeader({ editor }: EditorPanel) {
  const { requestClose, editing, kind, canSend, busy } = editor;
  return (
    <header>
      <button type="button" className="pz-link" onClick={requestClose} disabled={busy}>
        取消
      </button>
      <h2>{editing ? "编辑帖子" : kind === "announcement" ? "发公告" : "发帖"}</h2>
      <button type="submit" className="ev-primary" disabled={!canSend || editor.loading}>
        {busy ? "请稍候…" : editor.pending ? "核对结果" : editing ? "保存" : "发布"}
      </button>
    </header>
  );
}

function PostType({ editor }: EditorPanel) {
  const { kind, setKind } = editor;
  return (
    <div className="ev-seg" role="group" aria-label="类型">
      <button
        type="button"
        disabled={editor.locked}
        aria-pressed={kind === "post"}
        onClick={() => setKind("post")}
      >
        普通帖子
      </button>
      <button
        type="button"
        disabled={editor.locked}
        aria-pressed={kind === "announcement"}
        onClick={() => setKind("announcement")}
      >
        公告
      </button>
    </div>
  );
}

function PostBody({ editor }: EditorPanel) {
  const { area, body, kind, setBody, add } = editor;
  return (
    <>
      <label className="pz-sr" htmlFor="pz-editor-text">
        正文
      </label>
      <textarea
        id="pz-editor-text"
        ref={area}
        value={body}
        disabled={editor.locked}
        maxLength={POST_BODY_MAX}
        rows={4}
        placeholder={
          kind === "announcement"
            ? "告诉大家集合时间、地点变化或注意事项…"
            : "打个招呼、问个问题，或者晒一张照片"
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
    </>
  );
}

function Attachments({ editor }: EditorPanel) {
  const { files, remove, retry, locked, input } = editor;
  if (!files.length) return null;
  return (
    <ul className="pz-attach" aria-label="图片">
      {files.map((item) => (
        <li key={item.key} data-status={item.status}>
          <img src={item.preview} alt="" />
          {item.status === "uploading" && <span className="pz-attach-state">上传中…</span>}
          {item.status === "error" && (
            <button type="button" className="pz-upload-retry" onClick={() => void retry(item.key)}>
              重试上传
            </button>
          )}
          <button
            type="button"
            aria-label="去掉这张图"
            disabled={locked}
            onClick={() => remove(item.key)}
          >
            ×
          </button>
        </li>
      ))}
      {files.length < POST_IMAGES_MAX && (
        <li className="pz-attach-add">
          <button
            type="button"
            disabled={locked}
            aria-label="再加一张图"
            onClick={() => input.current?.click()}
          >
            +
          </button>
        </li>
      )}
    </ul>
  );
}

function EditorGuidance({ editor }: EditorPanel) {
  return (
    <div className="pz-write">
      <Cloud pose="write" className="sky-float" />
      <p className="pz-guidance">
        图文仅本场可见，请勿放入联系方式。
        {!editor.editing &&
          !editor.loading &&
          !editor.draftUnavailable &&
          "文字草稿保存在这台设备上。"}
      </p>
    </div>
  );
}

function EditorBody({ editor, organizer }: EditorPanel & { organizer: boolean }) {
  const { editing, dragging, restored, failed, error } = editor;
  return (
    <div className="pz-editor-body" data-dragging={dragging || undefined}>
      {!editing && organizer && <PostType editor={editor} />}
      <EditorGuidance editor={editor} />
      {editor.loading && (
        <CloudState className="pz-note" compact role="status">
          正在检查草稿…
        </CloudState>
      )}
      {editor.draftUnavailable && (
        <CloudState className="pz-note" compact role="status">
          暂时无法保存草稿，关闭前请复制文字。
        </CloudState>
      )}
      {restored && (
        <CloudState className="pz-note" compact>
          已恢复你上次没发出去的草稿。
        </CloudState>
      )}
      <PostBody editor={editor} />
      <Attachments editor={editor} />
      {failed?.message && (
        <CloudState className="pz-error" compact role="alert">
          {failed.message}
        </CloudState>
      )}
      {error && (
        <CloudState className="pz-error" compact role="alert">
          {error}
        </CloudState>
      )}
      {dragging && <p className="pz-drop">松手就加到帖子里</p>}
    </div>
  );
}

function UploadControls({ editor }: EditorPanel) {
  const { input, add, files, body } = editor;
  return (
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
        disabled={editor.locked || files.length >= POST_IMAGES_MAX}
        onClick={() => input.current?.click()}
      >
        <PropIcon name="camera" />
        加图片 {files.length > 0 && `${files.length}/${POST_IMAGES_MAX}`}
      </button>
      <span className="pz-count" aria-live="polite">
        {body.length}/{POST_BODY_MAX}
      </span>
    </footer>
  );
}

function EditorForm({ editor, organizer }: EditorPanel & { organizer: boolean }) {
  const { submit } = editor;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <EditorHeader editor={editor} />
      <EditorBody editor={editor} organizer={organizer} />
      <UploadControls editor={editor} />
    </form>
  );
}

export function PostEditor(props: EditorProps) {
  const editor = usePostEditor(props);
  const { onClose, organizer } = props;
  const { dialog, editing, requestClose, setDragging, add } = editor;
  return (
    <dialog
      ref={dialog}
      className="pz-editor"
      aria-label={editing ? "编辑帖子" : editor.kind === "announcement" ? "发公告" : "发帖"}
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
      <EditorForm editor={editor} organizer={organizer} />
    </dialog>
  );
}
