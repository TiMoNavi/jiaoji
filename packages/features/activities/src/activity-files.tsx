"use client";
import {
  FILE_EXTENSIONS,
  FILE_MAX_BYTES,
  FILES_PER_SLOT,
  type EntryFile,
  type EntryFileList,
  type UploadTicket,
} from "@jiaoji/schema";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiFailure, errorText, postAttachment } from "@jiaoji/api-client";
import { displayTime } from "./activity-state";
import { Confirm } from "./activity-controls";

const size = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
function fileRequest<T>(path: string, method = "GET", body?: unknown, signal?: AbortSignal) {
  const deadline = AbortSignal.timeout(60_000);
  return api<T>(path, method, body, signal ? AbortSignal.any([signal, deadline]) : deadline);
}
const extensions = FILE_EXTENSIONS.map((s) => "." + s);
type ListState = { base: string; files: EntryFile[]; error: string };
export function useEntryFiles(eventId: string, activityId: string | undefined, revision: unknown) {
  const base = activityId ? `/events/${eventId}/activities/${activityId}` : "";
  const [result, setResult] = useState<ListState>();
  const latest = useRef<AbortController | null>(null);
  const active = useRef("");
  const load = useCallback(async () => {
    if (!base || active.current !== base) return;
    latest.current?.abort();
    const controller = new AbortController();
    latest.current = controller;
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
      const list = await api<EntryFileList>(base + "/files", "GET", undefined, signal);
      if (!controller.signal.aborted) setResult({ base, files: list.files, error: "" });
    } catch (failure) {
      if (!controller.signal.aborted) setResult({ base, files: [], error: errorText(failure) });
    }
  }, [base]);
  useEffect(() => {
    active.current = base;
    void load();
    return () => {
      active.current = "";
      latest.current?.abort();
    };
  }, [base, load, revision]);
  const current = result?.base === base ? result : null;
  return {
    base,
    files: current?.files ?? [],
    error: current?.error,
    loading: !!base && !current,
    load,
  };
}

export function FilesNotice({ list }: { list: ReturnType<typeof useEntryFiles> }) {
  if (list.loading)
    return (
      <p role="status" className="ac-muted">
        正在读取附件…
      </p>
    );
  if (!list.error) return null;
  return (
    <p role="alert" className="ac-error">
      未能读取附件。{list.error}{" "}
      <button className="ac-link" type="button" onClick={() => void list.load()}>
        重试读取
      </button>
    </p>
  );
}
type Props = {
  entryId: string;
  list: ReturnType<typeof useEntryFiles>;
  canUpload: boolean;
  canRemove?: boolean;
  heading?: string;
  timeZone: string;
};
type Attempt = { file: File; uploadedId?: string };
function validate(file: File) {
  if (!file.size) return "不能上传空文件。";
  if (file.size > FILE_MAX_BYTES) return "单个文件最多 50 MB。";
  if (file.name.length > 120) return "文件名最多 120 字，请改名后再选。";
  if (!extensions.some((ext) => file.name.toLowerCase().endsWith(ext)))
    return "不支持这种文件，请换成下方列出的格式。";
  return "";
}

/** 直传成功后若没收到确认响应，优先用同一编号复核，避免产生两个同名版本。 */
async function transfer(
  { list: { base }, entryId }: Props,
  attempt: Attempt,
  stage: (message: string) => void,
  signal: AbortSignal,
) {
  const { file } = attempt;
  if (!attempt.uploadedId) {
    const ticket = await fileRequest<UploadTicket>(
      `${base}/entries/${entryId}/files`,
      "POST",
      {
        name: file.name,
        size: file.size,
      },
      signal,
    );
    await postAttachment(ticket, file, signal);
    attempt.uploadedId = ticket.id;
  }
  stage("正在检查文件…");
  await fileRequest(`${base}/files/${attempt.uploadedId}/complete`, "POST");
}

function useTransfer(props: Props, stage: (message: string) => void) {
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  async function begin(attempt: Attempt) {
    const controller = new AbortController();
    current.current = controller;
    try {
      await transfer(props, attempt, stage, controller.signal);
    } catch (failure) {
      if (controller.signal.aborted)
        throw new ApiFailure("network", "已取消上传，可重新选择文件。");
      throw failure;
    } finally {
      current.current = null;
    }
  }
  return { begin, cancel: () => current.current?.abort() };
}
function useFiles(props: Props) {
  const { list, canUpload } = props;
  const [busy, stage] = useState("");
  const [error, setError] = useState("");
  const [retry, keep] = useState<Attempt | null>(null);
  const { begin, cancel } = useTransfer(props, stage);
  const lock = useRef(false);
  async function run(message: string, work: () => Promise<unknown>, attempt?: Attempt) {
    if (lock.current) return;
    lock.current = true;
    stage(message);
    setError("");
    keep(null);
    try {
      await work();
    } catch (failure) {
      setError(errorText(failure));
      if (attempt) keep(retryFor(failure, attempt));
    } finally {
      await list.load();
      stage("");
      lock.current = false;
    }
  }
  function upload(attempt: Attempt) {
    if (!canUpload || lock.current) return;
    const problem = validate(attempt.file);
    if (problem) {
      setError(problem);
      keep(null);
      return;
    }
    void run("正在上传…", () => begin(attempt), attempt);
  }
  return { run, upload, busy, error, retry, cancel };
}
function retryFor(failure: unknown, attempt: Attempt) {
  if (failure instanceof ApiFailure) {
    if (
      ["unauthorized", "forbidden", "payload_too_large", "validation_failed"].includes(failure.code)
    )
      return null;
    if (failure.code === "not_found" || failure.code === "conflict") return { file: attempt.file };
  }
  return attempt;
}
type Actions = ReturnType<typeof useFiles>;

function Upload({ actions }: { actions: Actions }) {
  const { busy, upload, retry } = actions;
  return (
    <div className="ac-upload">
      <div className="ac-actions">
        <label className="ac-secondary ac-file-input">
          添加附件
          <input
            type="file"
            disabled={!!busy}
            accept={extensions.join(",")}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) upload({ file });
            }}
          />
        </label>
        {retry && (
          <button
            className="ac-secondary"
            type="button"
            disabled={!!busy}
            onClick={() => upload(retry)}
          >
            {retry.uploadedId ? "重试检查" : "重新上传"} · {retry.file.name}
          </button>
        )}
      </div>
      <small>
        最多 {FILES_PER_SLOT} 个附件，单个不超过 50 MB。同名会保留旧版本，检查通过后才展示。
      </small>
      <details>
        <summary>支持的文件格式</summary>
        <small>{FILE_EXTENSIONS.join("、")}</small>
      </details>
    </div>
  );
}

function useDownload(base: string, fileId: string) {
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), [base, fileId]);
  return async () => {
    const path = `${base}/files/${fileId}`;
    const controller = new AbortController();
    pending.current = controller;
    const result = await fileRequest<{ url: string }>(path, "GET", undefined, controller.signal);
    // 撤回授权或切换活动后，不再使用旧请求返回的地址。下载时服务端会再次核对权限。
    if (controller.signal.aborted) return;
    if (result.url !== "/api" + path + "/download") throw new Error("下载地址已失效，请刷新后再试");
    window.location.assign(result.url);
  };
}

function Attachment({ props, file, actions }: { props: Props; file: EntryFile; actions: Actions }) {
  const { base } = props.list;
  const download = useDownload(base, file.id);
  const { busy, run } = actions;
  return (
    <li>
      <button
        type="button"
        className="ac-link"
        disabled={!!busy}
        onClick={() => void run("正在准备下载…", download)}
      >
        {file.name}
      </button>
      {file.superseded && <span className="ac-badge">旧版本</span>}
      <small>
        {[
          size(file.size),
          file.uploader_name,
          file.team_name,
          displayTime(file.created_at, props.timeZone),
        ]
          .filter(Boolean)
          .join(" · ")}
      </small>
      {(props.canRemove ?? props.canUpload) && file.removable && (
        <Confirm
          label="撤下附件"
          question={`确认撤下“${file.name}”？`}
          disabled={!!busy}
          onConfirm={() =>
            void run("正在撤下…", () => fileRequest(`${base}/files/${file.id}`, "DELETE"))
          }
        />
      )}
    </li>
  );
}

export function EntryFiles(props: Props) {
  const actions = useFiles(props);
  const { list, canUpload, entryId } = props;
  const files = list.files.filter((file) => file.entry_id === entryId);
  if (!canUpload && !files.length && !actions.error) return null;
  return (
    <section className="ac-files">
      <h4>
        {props.heading ?? "附件"}
        {files.length > 0 && ` · ${files.filter((f) => !f.superseded).length}`}
      </h4>
      {files.length > 0 && (
        <ul>
          {files.map((file) => (
            <Attachment key={file.id} file={file} props={props} actions={actions} />
          ))}
        </ul>
      )}
      {actions.busy && (
        <div className="ac-actions">
          <p role="status">{actions.busy}</p>
          {canUpload && actions.busy === "正在上传…" && (
            <button type="button" className="ac-link" onClick={actions.cancel}>
              取消上传
            </button>
          )}
        </div>
      )}
      {actions.error && (
        <p role="alert" className="ac-error">
          {actions.error}
        </p>
      )}
      {canUpload && <Upload actions={actions} />}
    </section>
  );
}
