"use client";

/** 项目附件：传、下、撤。文件直传对象存储，下载用几分钟后失效的地址。 */
import {
  FILE_EXTENSIONS,
  FILE_MAX_BYTES,
  type EntryFile,
  type EntryFileList,
} from "@jiaoji/schema";
import { useCallback, useEffect, useState } from "react";
import { api, ApiFailure, errorText, postAttachment } from "@jiaoji/api-client";

/** 一个看板的全部附件；板块内容变了（version 不同或条目数变了）就重读 */
export function useEntryFiles(eventId: string, activityId: string, entries: number) {
  const base = `/events/${eventId}/activities/${activityId}`;
  const [files, setFiles] = useState<EntryFile[]>([]);
  const load = useCallback(
    () =>
      // 读不到附件不影响看项目
      api<EntryFileList>(`${base}/files`).then(
        (list) => setFiles(list.files),
        () => setFiles([]),
      ),
    [base],
  );
  useEffect(() => {
    void load();
  }, [load, entries]);
  return { base, files, load };
}

const size = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const when = (iso: string) =>
  new Date(iso).toLocaleString("zh-CN", {
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

type FileProps = {
  base: string;
  entryId: string;
  files: EntryFile[];
  canUpload: boolean;
  onChange: () => Promise<unknown>;
};

function useFileActions({ base, entryId, onChange }: FileProps) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function run(label: string, work: () => Promise<unknown>) {
    setBusy(label);
    setError("");
    try {
      await work();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy("");
      await onChange();
    }
  }

  const upload = (file: File) =>
    run("正在上传…", async () => {
      if (file.size > FILE_MAX_BYTES)
        throw new ApiFailure("validation_failed", "单个文件最多 50 MB");
      const ticket = await api<{ id: string; url: string; fields: Record<string, string> }>(
        `${base}/entries/${entryId}/files`,
        "POST",
        { name: file.name, size: file.size },
      );
      await postAttachment(ticket, file);
      setBusy("正在检查文件…");
      await api(`${base}/files/${ticket.id}/complete`, "POST");
    });
  return { run, busy, error, upload };
}

function renderAttachment(
  file: EntryFile,
  base: string,
  { run, busy }: ReturnType<typeof useFileActions>,
) {
  return (
    <p key={file.id} className="act-hint">
      <button
        type="button"
        className="ap-link"
        onClick={() =>
          void run("", async () => {
            const { url } = await api<{ url: string }>(`${base}/files/${file.id}`);
            window.location.assign(url);
          })
        }
      >
        {file.name}
      </button>{" "}
      {file.superseded && "（旧版本）"}
      {size(file.size)} · {file.uploader_name}
      {file.team_name && ` · ${file.team_name}`} · {when(file.created_at)}
      {file.removable && (
        <button
          type="button"
          className="ap-link"
          disabled={Boolean(busy)}
          onClick={() => {
            if (window.confirm(`撤下“${file.name}”？`)) {
              void run("", () => api(`${base}/files/${file.id}`, "DELETE"));
            }
          }}
        >
          撤下
        </button>
      )}
    </p>
  );
}

export function EntryFiles(props: FileProps) {
  const { files, base, canUpload } = props;
  const actions = useFileActions(props);
  const { busy, error, upload } = actions;
  return (
    <div>
      {files.map((file) => renderAttachment(file, base, actions))}
      {canUpload && (
        <label className="ap-link">
          {busy || "添加附件"}
          <input
            type="file"
            hidden
            disabled={Boolean(busy)}
            accept={FILE_EXTENSIONS.map((extension) => `.${extension}`).join(",")}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void upload(file);
            }}
          />
        </label>
      )}
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
    </div>
  );
}
