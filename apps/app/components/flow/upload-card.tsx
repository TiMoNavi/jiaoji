"use client";

import { useContext, useRef, useState, type DragEvent, type FormEvent } from "react";
import { Check, FileText, ImagePlus, Link2, X } from "lucide-react";
import { ChatContext } from "@jiaoji/web-kit/components/flow/chat-context";
import { useUploads, type UploadRow } from "./use-uploads";
import { InterviewUploadContext } from "./use-interview-files";
import { Viewer } from "@jiaoji/web-kit/components/flow/viewer";
import { hideContacts } from "@jiaoji/web-kit/components/flow/store";

/*
 * 上传：AI 在对话里请你发资料（ui.request_upload）。拖进来或点一下选，也能贴链接；
 * 文件直传到对象存储，再由服务端读出来，每一项都能看到传到哪、读完没有。发出去的只是一句话，
 * AI 自己用 profile.get_context / material.* 去读，读不了的会直接告诉你原因。
 * 版式改自 AffectUI 的 Dropzone。
 */

const size = (n: number) =>
  n > 1024 * 1024
    ? `${(n / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(n / 1024))} KB`;

function useUploadCard(turn: number, kinds: UploadRow["kind"][]) {
  const { turn: now, waiting, send } = useContext(ChatContext);
  const review = useContext(InterviewUploadContext);
  const live = now === turn && !waiting;
  const uploads = useUploads();
  const [over, setOver] = useState(false);
  const [sent, setSent] = useState<"sent" | "skipped" | "reviewed">();
  const [link, setLink] = useState("");
  const [viewing, setViewing] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const wantsFiles = kinds.includes("file") || kinds.includes("photo");
  const pictures = uploads.rows
    .filter((r) => r.preview && r.status === "ready" && !r.error)
    .map((r) => ({ url: r.preview!, name: r.name }));
  const view = (row: UploadRow) => setViewing(pictures.findIndex((p) => p.url === row.preview));
  return {
    now,
    review,
    send,
    live,
    ...uploads,
    over,
    setOver,
    sent,
    setSent,
    link,
    setLink,
    viewing,
    setViewing,
    input,
    wantsFiles,
    pictures,
    view,
  };
}

type UploadState = ReturnType<typeof useUploadCard>;

function pictureViewer({ viewing, setViewing, pictures }: UploadState) {
  return (
    viewing !== null &&
    viewing >= 0 && (
      <Viewer
        pictures={pictures}
        index={viewing}
        onIndex={setViewing}
        onClose={() => setViewing(null)}
      />
    )
  );
}

function sentCard(state: UploadState, answer?: string) {
  const { sent, good, view } = state;
  return (
    <div className="tp-up-done">
      <p className="tp-ask-done">
        <Check aria-hidden />
        {sent === "reviewed" || answer?.startsWith("我选了")
          ? "已按你确认的资料范围继续访谈"
          : sent === "sent"
            ? `已经发给 AI：${good.length} 项资料`
            : answer && /^(我传好了|我给了链接|没有，先跳过)/.test(answer)
              ? `你的回答：${answer}`
              : "这一步先放下了"}
      </p>
      {sent === "sent" && (
        <ul>
          {good.map((r) => (
            <li key={r.key}>
              <Thumb row={r} onView={() => view(r)} />
            </li>
          ))}
        </ul>
      )}
      {pictureViewer(state)}
    </div>
  );
}

function dropArea({ live, addFiles, setOver, input, over }: UploadState) {
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (live) addFiles(Array.from(e.dataTransfer.files));
  };
  return (
    <button
      type="button"
      className="tp-up-drop"
      data-over={over || undefined}
      disabled={!live}
      onClick={() => input.current?.click()}
      onDragOver={(e) => (e.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <span className="tp-up-fan" aria-hidden>
        <i />
        <i />
        <i>
          <ImagePlus />
        </i>
      </span>
      <b>{over ? "松手就收到了" : "把简历、作品集、截图拖到这里"}</b>
      <small>或者点一下选择。PDF、Word、Markdown、图片，每个不超过 20 MB</small>
    </button>
  );
}

function fileInput({ input, addFiles }: UploadState) {
  return (
    <input
      ref={input}
      type="file"
      multiple
      accept={[
        ".pdf",
        ".docx",
        ".pptx",
        ".xlsx",
        ".md",
        ".txt",
        ".html",
        "image/png",
        "image/jpeg",
        "image/webp",
      ].join(",")}
      className="tp-hidden-file"
      tabIndex={-1}
      aria-label="选择文件"
      onChange={(e) => (addFiles(Array.from(e.target.files ?? [])), (e.target.value = ""))}
    />
  );
}

function linkForm({ live, link, setLink, addLink }: UploadState) {
  const submitLink = (e: FormEvent) => {
    e.preventDefault();
    if (!live || !link.trim()) return;
    void addLink(link);
    setLink("");
  };
  return (
    <form className="tp-up-link" onSubmit={submitLink}>
      <Link2 aria-hidden />
      <input
        value={link}
        disabled={!live}
        placeholder="贴一个你的作品、主页或开源项目的链接"
        aria-label="链接"
        inputMode="url"
        onChange={(e) => setLink(e.target.value)}
      />
      <button type="submit" disabled={!live || !link.trim()}>
        添加
      </button>
    </form>
  );
}

function uploadRows({ rows, view, remove, retry }: UploadState) {
  return (
    <ul className="tp-up-rows">
      {rows.map((r) => (
        <li key={r.key} data-error={r.error ? "" : undefined}>
          <Thumb row={r} onView={() => view(r)} />
          <span>
            <b>{r.name}</b>
            <small>
              {r.error ?? r.text}
              {r.size > 0 && !r.error ? ` · ${size(r.size)}` : ""}
            </small>
            {!r.error && r.kind !== "link" && (
              <i
                className="tp-up-bar"
                data-done={r.progress >= 1 || undefined}
                style={{ width: `${Math.round(r.progress * 100)}%` }}
              />
            )}
          </span>
          {r.status === "ready" && !r.error && <Check className="tp-up-ok" aria-hidden />}
          {r.error && (
            <button type="button" onClick={() => retry(r.key)}>
              重试
            </button>
          )}
          <button type="button" aria-label={`去掉 ${r.name}`} onClick={() => remove(r.key)}>
            <X aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

function uploadActions({ live, busy, good, setSent, send, review }: UploadState) {
  const submit = () => {
    if (!live || busy || good.length === 0) return;
    if (review) {
      const files = good.map(({ name, materialId, kind }) => ({
        name,
        id: materialId ?? "",
        kind,
      }));
      review(files, () => setSent("reviewed"));
      return;
    }
    setSent("sent");
    const files = good.filter((r) => r.kind !== "link").map((r) => hideContacts(r.name));
    const links = good.filter((r) => r.kind === "link").map((r) => hideContacts(r.name));
    send(
      [
        files.length ? `我传好了：${files.join("、")}` : "",
        links.length ? `我给了链接：${links.join(" ")}` : "",
        "你看一下。",
      ]
        .filter(Boolean)
        .join("，")
        .replace("，你看一下。", "。你看一下。"),
      [],
    );
  };
  const skip = () => {
    if (!live) return;
    setSent("skipped");
    send("没有，先跳过", []);
  };
  return { submit, skip };
}

function uploadFooter(state: UploadState) {
  const { live, busy, good } = state;
  const { submit, skip } = uploadActions(state);
  return (
    <footer>
      <button
        type="button"
        className="tp-ask-go"
        disabled={!live || busy || good.length === 0}
        onClick={submit}
      >
        {busy
          ? `正在读取资料（已读完 ${good.length} 项）`
          : state.review && good.some((item) => item.kind !== "photo")
            ? "核对访谈资料"
            : `发给 AI 看看${good.length ? `（${good.length}）` : ""}`}
      </button>
      <button type="button" className="tp-ask-skip" disabled={!live} onClick={skip}>
        没有，先跳过
      </button>
    </footer>
  );
}

export function UploadCard({
  turn,
  kinds = ["file", "link", "photo"],
  hint,
  answer,
}: {
  turn: number;
  kinds?: Array<"file" | "link" | "photo">;
  hint?: string;
  answer?: string;
}) {
  const state = useUploadCard(turn, kinds);
  const { sent, now, wantsFiles, rows } = state;
  if (sent || now > turn) return sentCard(state, answer);
  return (
    <section className="tp-up" aria-label="上传资料">
      {hint && <p className="pp-hint">{hint}</p>}
      {wantsFiles && (
        <>
          {dropArea(state)}
          {fileInput(state)}
        </>
      )}
      {kinds.includes("link") && linkForm(state)}
      {rows.length > 0 && uploadRows(state)}
      {uploadFooter(state)}
      {pictureViewer(state)}
    </section>
  );
}

/** 图片是缩略图，点开看大图；别的文件是一个带后缀的小标，链接是链接图标。 */
function Thumb({ row, onView }: { row: UploadRow; onView: () => void }) {
  if (row.preview && row.status === "ready" && !row.error)
    return (
      <button
        type="button"
        className="tp-up-thumb"
        aria-label={`查看 ${row.name}`}
        onClick={onView}
      >
        <img src={row.preview} alt="" />
      </button>
    );
  if (row.kind === "link")
    return (
      <span className="tp-up-thumb" data-doc>
        <Link2 aria-hidden />
      </span>
    );
  const ext = (row.name.split(".").pop() ?? "").slice(0, 4).toUpperCase();
  return (
    <span className="tp-up-thumb" data-doc>
      <FileText aria-hidden />
      <em>{ext}</em>
    </span>
  );
}
