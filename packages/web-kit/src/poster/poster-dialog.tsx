"use client";

import { useEffect, useId, useRef, useState } from "react";
import { posterFilename, saveImage, toPng } from "./download";
import { preparePortraits, verifyPortraits, type Portraits } from "./portraits";
import { posterChoices, posterText, type PosterSource } from "./model";
import { PosterGraphic } from "./poster";
import { usePosterBackground, PosterBackground } from "./poster-background";

export type ReadPoster = (signal: AbortSignal) => Promise<PosterSource>;
type Props = { title: string; label?: string; className?: string } & (
  { source: PosterSource; read?: never } | { read: ReadPoster; source?: never }
);
type Ready = { source: PosterSource; read?: ReadPoster; portraits?: Portraits };
type Attempt = Ready & { attempt: number };
type SheetProps = Ready & { close: () => void; retry: () => void };

export async function verifyPoster({ source, read, portraits }: Ready, signal: AbortSignal) {
  if (portraits) await verifyPortraits(portraits, signal);
  if (!read) return;
  const latest = await read(signal);
  if (signal.aborted || JSON.stringify(latest) !== JSON.stringify(source))
    throw Error("海报内容或署名已变化，请重新生成");
}

function useSheet(props: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const active = useRef<AbortController | null>(null);
  const [ready, setReady] = useState<Attempt>();
  const attempt = useRef(0);
  const [error, fail] = useState("");
  useEffect(() => () => active.current?.abort(), []);
  function clear() {
    active.current?.abort();
    setReady(undefined);
    fail("");
  }
  async function open() {
    clear();
    dialog.current?.showModal();
    const task = new AbortController();
    active.current = task;
    try {
      const source = props.read ? await props.read(task.signal) : props.source;
      const portraits = await preparePortraits(source, task.signal);
      if (!task.signal.aborted)
        setReady({ source, read: props.read, portraits, attempt: ++attempt.current });
    } catch (reason) {
      if (!task.signal.aborted) fail(message(reason));
    }
  }
  const close = () => dialog.current?.close();
  return { dialog, ready, error, open, close, clear };
}

function message(reason: unknown) {
  return reason instanceof Error && !(reason instanceof DOMException)
    ? reason.message
    : "图片生成失败，请刷新后重试。";
}

/** 发布成功页直接保存当前邀请，无需先打开大图。 */
export function useInvitationDownload(title: string) {
  const preview = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, fail] = useState("");
  const [started, begin] = useState(false);
  async function download() {
    const element = preview.current?.querySelector("svg");
    if (!element || saving) return;
    setSaving(true);
    begin(false);
    fail("");
    try {
      const png = await toPng(element);
      if (!preview.current?.contains(element)) return;
      saveImage(posterFilename(title), png);
      begin(true);
    } catch (reason) {
      if (preview.current) fail(message(reason));
    } finally {
      if (preview.current) setSaving(false);
    }
  }
  return { preview, saving, error, download, started };
}

function useImage(sheet: SheetProps) {
  const svg = useRef<HTMLDivElement>(null);
  const [image, show] = useState("");
  const [error, fail] = useState("");
  const [saving, save] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    const task = new AbortController();
    active.current = task;
    const element = svg.current?.querySelector("svg");
    async function render() {
      if (!element) throw Error("海报暂时打不开，请重新生成");
      const data = await toPng(element);
      if (task.signal.aborted) return;
      await verifyPoster(sheet, task.signal);
      if (!task.signal.aborted) show(data);
    }
    void render().catch((reason) => {
      if (!task.signal.aborted) fail(message(reason));
    });
    return () => task.abort();
  }, [sheet.read, sheet.source]);
  async function download(filename: string) {
    const signal = active.current?.signal;
    if (!signal || signal.aborted || !image || saving) return;
    save(true);
    try {
      await verifyPoster(sheet, signal);
      if (!signal.aborted && svg.current?.closest("dialog")?.open) saveImage(filename, image);
    } catch (reason) {
      if (!signal.aborted) {
        show("");
        fail(message(reason));
      }
    } finally {
      if (!signal.aborted) save(false);
    }
  }
  return { svg, image, error, saving, download };
}

function ImagePreview({
  sheet,
  variant,
  title,
  background,
}: {
  sheet: SheetProps;
  variant: string;
  title: string;
  background?: string | null;
}) {
  const preview = useImage(sheet);
  const { image, error, svg } = preview;
  const id = useId().replace(/[^a-z0-9_-]/gi, "");
  const filename = posterFilename(title);
  const source = background ? { ...sheet.source, background } : sheet.source;
  return (
    <>
      <div ref={svg} hidden>
        {!error && (
          <PosterGraphic
            id={"sheet-" + id}
            source={source}
            variant={variant}
            portraits={sheet.portraits}
          />
        )}
      </div>
      {image ? (
        <img src={image} alt={title + "的海报"} />
      ) : (
        <p role={error ? "alert" : "status"}>{error || "正在生成图片…"}</p>
      )}
      <ImageActions sheet={sheet} preview={preview} filename={filename} />
      {image && <p className="ev-hint">手机上也可以长按图片保存</p>}
    </>
  );
}

type ImageActionsProps = {
  sheet: SheetProps;
  preview: ReturnType<typeof useImage>;
  filename: string;
};
function ImageActions({ sheet, preview, filename }: ImageActionsProps) {
  const { image, error, saving, download } = preview;
  return (
    <div className="ev-dialog-row">
      <button type="button" className="ev-ghost" onClick={sheet.close}>
        关闭
      </button>
      {error && (
        <button type="button" className="ev-primary" onClick={sheet.retry}>
          重新生成
        </button>
      )}
      {image &&
        (sheet.read ? (
          <button
            type="button"
            className="ev-primary"
            disabled={saving}
            onClick={() => void download(filename)}
          >
            {saving ? "正在核对…" : "下载图片"}
          </button>
        ) : (
          <a className="ev-primary" href={image} download={filename}>
            下载图片
          </a>
        ))}
    </div>
  );
}

function Sheet({ title, ...sheet }: SheetProps & { title: string }) {
  const options = posterChoices(sheet.source.host);
  const [variant, choose] = useState(options[0].id);
  const background = usePosterBackground();
  const preview = background.preview;
  return (
    <>
      {options.length > 1 && (
        <label>
          海报样式
          <select value={variant} onChange={(e) => choose(e.target.value)}>
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {sheet.read && (
        <PosterBackground localOnly background={background} hasImage={!!preview} disabled={false} />
      )}
      <ImagePreview
        key={variant + "-" + preview}
        sheet={sheet}
        title={title}
        variant={variant}
        background={preview}
      />
    </>
  );
}

export function PosterDialog(props: Props) {
  const { dialog, ready, error, open, close, clear } = useSheet(props);
  const label = props.label ?? "分享海报";
  const title = posterText(props.title) || "活动";
  return (
    <>
      <button type="button" className={props.className} onClick={() => void open()}>
        {label}
      </button>
      <dialog
        ref={dialog}
        className="ev-poster-dialog"
        aria-label={props.read ? label : "活动海报"}
        onClose={clear}
      >
        {ready ? (
          <Sheet key={ready.attempt} {...ready} title={title} close={close} retry={open} />
        ) : (
          <>
            <p role={error ? "alert" : "status"}>{error || "正在核对海报内容…"}</p>
            <div className="ev-dialog-row">
              <button className="ev-ghost" type="button" onClick={close}>
                关闭
              </button>
              {error && (
                <button className="ev-primary" type="button" onClick={() => void open()}>
                  重试
                </button>
              )}
            </div>
          </>
        )}
      </dialog>
    </>
  );
}
