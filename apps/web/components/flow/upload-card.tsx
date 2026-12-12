"use client";

import { useContext, useEffect, useRef, useState, type DragEvent } from "react";
import { Check, FileText, ImagePlus, RotateCcw, X } from "lucide-react";
import type { Attachment } from "./composer";
import { ChatContext } from "./chat-context";
import { Viewer } from "./viewer";

/*
 * 上传：AI 在对话里请你发资料。拖进来或点一下选，能看到每个文件传到哪了；图片点开看大图。
 * 版式改自 AffectUI 的 Dropzone。原型里不会真的上传，进度是模拟的，文件只在本机显示。
 */

type Row = { id: number; name: string; size: number; kind: "image" | "file"; url?: string; progress: number; error?: string };

const LIMIT = 10 * 1024 * 1024;
const OK = /\.(png|jpe?g|webp|gif|pdf|docx?)$/i;
const size = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function UploadCard({ turn }: { turn: number }) {
  const { turn: now, waiting, send } = useContext(ChatContext);
  const live = now === turn && !waiting;
  const [rows, setRows] = useState<Row[]>([]);
  const [over, setOver] = useState(false);
  const [sent, setSent] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const next = useRef(0);

  // 模拟上传进度
  useEffect(() => {
    if (!rows.some((r) => !r.error && r.progress < 1)) return;
    const timer = window.setInterval(() => setRows((list) => list.map((r) => (r.error || r.progress >= 1 ? r : { ...r, progress: Math.min(1, r.progress + 0.09 + Math.random() * 0.12) }))), 140);
    return () => window.clearInterval(timer);
  }, [rows]);

  const add = (files: FileList | File[]) => {
    if (!live) return;
    const added = Array.from(files).map<Row>((f) => ({
      id: ++next.current,
      name: f.name,
      size: f.size,
      kind: f.type.startsWith("image/") ? "image" : "file",
      url: f.type.startsWith("image/") ? URL.createObjectURL(f) : undefined,
      progress: 0,
      error: !OK.test(f.name) ? "这种文件我读不了" : f.size > LIMIT ? "太大了，超过 10 MB" : undefined,
    }));
    setRows((list) => [...list, ...added].slice(0, 8));
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    add(e.dataTransfer.files);
  };

  const good = rows.filter((r) => !r.error);
  const uploading = good.some((r) => r.progress < 1);
  const pictures = rows.filter((r) => r.kind === "image" && r.url && !r.error).map((r) => ({ url: r.url!, name: r.name }));
  const view = (row: Row) => setViewing(pictures.findIndex((p) => p.url === row.url));

  const submit = () => {
    if (!live || uploading || good.length === 0) return;
    setSent(true);
    const files: Attachment[] = good.map((r) => ({ id: r.id, kind: r.kind, name: r.name, url: r.url }));
    send("", files);
  };
  const skip = () => {
    if (!live) return;
    setSent(true);
    send("没有，先跳过", []);
  };

  // 发出去了：留一排缩略图，还能点开看
  if (sent || now > turn) {
    return (
      <div className="tp-up-done">
        <p className="tp-ask-done">
          <Check aria-hidden />
          {good.length ? `已经发给 AI：${good.length} 个文件` : "这一步先跳过了"}
        </p>
        {good.length > 0 && (
          <ul>
            {good.map((r) => (
              <li key={r.id}>
                <Thumb row={r} onView={() => view(r)} />
              </li>
            ))}
          </ul>
        )}
        {viewing !== null && viewing >= 0 && <Viewer pictures={pictures} index={viewing} onIndex={setViewing} onClose={() => setViewing(null)} />}
      </div>
    );
  }

  return (
    <section className="tp-up" aria-label="上传资料">
      <button type="button" className="tp-up-drop" data-over={over || undefined} disabled={!live} onClick={() => input.current?.click()} onDragOver={(e) => (e.preventDefault(), setOver(true))} onDragLeave={() => setOver(false)} onDrop={drop}>
        <span className="tp-up-fan" aria-hidden>
          <i />
          <i />
          <i>
            <ImagePlus />
          </i>
        </span>
        <b>{over ? "松手就收到了" : "把简历、作品图、截图拖到这里"}</b>
        <small>或者点一下选择。PDF、Word、图片，每个不超过 10 MB</small>
      </button>
      <input ref={input} type="file" multiple accept="image/*,.pdf,.doc,.docx" className="tp-hidden-file" tabIndex={-1} aria-hidden onChange={(e) => (add(e.target.files ?? []), (e.target.value = ""))} />

      {rows.length > 0 && (
        <ul className="tp-up-rows">
          {rows.map((r) => (
            <li key={r.id} data-error={r.error ? "" : undefined}>
              <Thumb row={r} onView={() => view(r)} />
              <span>
                <b>{r.name}</b>
                <small>{r.error ?? `${size(r.size)}${r.progress < 1 ? ` · ${Math.round(r.progress * 100)}%` : ""}`}</small>
                {!r.error && <i className="tp-up-bar" data-done={r.progress >= 1 || undefined} style={{ width: `${Math.round(r.progress * 100)}%` }} />}
              </span>
              {r.progress >= 1 && !r.error ? (
                <Check className="tp-up-ok" aria-hidden />
              ) : (
                r.error && (
                  <button type="button" aria-label={`重新选择 ${r.name}`} onClick={() => (setRows((l) => l.filter((x) => x.id !== r.id)), input.current?.click())}>
                    <RotateCcw aria-hidden />
                  </button>
                )
              )}
              <button type="button" aria-label={`去掉 ${r.name}`} onClick={() => setRows((l) => l.filter((x) => x.id !== r.id))}>
                <X aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}

      <footer>
        <button type="button" className="tp-ask-go" disabled={!live || uploading || good.length === 0} onClick={submit}>
          {uploading ? "还在传…" : `发给 AI 看看${good.length ? `（${good.length}）` : ""}`}
        </button>
        <button type="button" className="tp-ask-skip" disabled={!live} onClick={skip}>
          没有，先跳过
        </button>
      </footer>
      {viewing !== null && viewing >= 0 && <Viewer pictures={pictures} index={viewing} onIndex={setViewing} onClose={() => setViewing(null)} />}
    </section>
  );
}

/** 图片是缩略图，点开看大图；别的文件是一个带后缀的小标。 */
function Thumb({ row, onView }: { row: Row; onView: () => void }) {
  if (row.kind === "image" && row.url && !row.error)
    return (
      <button type="button" className="tp-up-thumb" aria-label={`查看 ${row.name}`} onClick={onView}>
        {/* eslint-disable-next-line @next/next/no-img-element -- 本机临时预览 */}
        <img src={row.url} alt="" />
      </button>
    );
  const ext = (row.name.split(".").pop() ?? "").slice(0, 4).toUpperCase();
  return (
    <span className="tp-up-thumb" data-doc>
      <FileText aria-hidden />
      <em>{ext}</em>
    </span>
  );
}
