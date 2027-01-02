"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { errorText } from "@jiaoji/api-client";
import {
  STATUS_TEXT,
  materialProblem,
  rejectReason,
  submitLink,
  uploadFile,
  waitParsed,
  type MaterialStatus,
} from "@jiaoji/web-kit/lib/materials";

export type UploadRow = {
  key: number;
  kind: "file" | "photo" | "link";
  name: string;
  size: number;
  /** 上传进度 0–1（链接没有） */
  progress: number;
  /** 服务端状态：上传完才有 */
  status?: MaterialStatus;
  /** 给人看的状态文字 */
  text: string;
  error?: string;
  /** 图片的本地预览 */
  preview?: string;
  materialId?: string;
  file?: File;
};

function useUploadQueue() {
  const [rows, setRows] = useState<UploadRow[]>([]);
  const next = useRef(0);
  const previews = useRef(new Set<string>());
  useEffect(() => {
    const current = previews.current;
    for (const url of current)
      if (!rows.some((row) => row.preview === url)) {
        URL.revokeObjectURL(url);
        current.delete(url);
      }
    for (const row of rows) if (row.preview) current.add(row.preview);
  }, [rows]);
  useEffect(
    () => () => {
      for (const url of previews.current) URL.revokeObjectURL(url);
    },
    [],
  );
  const patch = useCallback(
    (key: number, change: Partial<UploadRow>) =>
      setRows((list) => list.map((r) => (r.key === key ? { ...r, ...change } : r))),
    [],
  );
  return { rows, setRows, next, patch };
}

type UploadQueue = ReturnType<typeof useUploadQueue>;

/** 解析：每个文件上传完就各自等自己的结果 */
function useParsing(patch: UploadQueue["patch"]) {
  return useCallback(
    async (key: number, id: string) => {
      try {
        const [item] = await waitParsed(
          [id],
          ([m]) =>
            m &&
            patch(key, {
              status: m.status,
              text: STATUS_TEXT[m.status],
              error: m.status === "failed" ? (m.error ?? "没读成") : undefined,
            }),
        );
        patch(key, { error: materialProblem(item) });
      } catch (failure) {
        patch(key, { error: errorText(failure) });
      }
    },
    [patch],
  );
}

type Watch = ReturnType<typeof useParsing>;

function uploadItem(file: File, key: number, patch: UploadQueue["patch"], watch: Watch) {
  void uploadFile(file, (done) =>
    patch(key, {
      progress: done,
      text: done < 1 ? `上传中 ${Math.round(done * 100)}%` : "已上传，等服务端读",
    }),
  )
    .then((id) => {
      patch(key, {
        progress: 1,
        materialId: id,
        status: "uploaded",
        text: STATUS_TEXT.uploaded,
      });
      return watch(key, id);
    })
    .catch((failure) => patch(key, { error: errorText(failure), text: "没传成" }));
}

function useFiles({ next, patch, setRows }: UploadQueue, watch: Watch) {
  return useCallback(
    (files: Iterable<File>) => {
      for (const file of files) {
        const key = ++next.current;
        const reason = rejectReason(file);
        const isImage = file.type.startsWith("image/");
        const preview = isImage && !reason ? URL.createObjectURL(file) : undefined;
        setRows((list) =>
          [
            ...list,
            {
              key,
              kind: (isImage ? "photo" : "file") as UploadRow["kind"],
              name: file.name,
              size: file.size,
              progress: 0,
              text: reason ?? "上传中",
              error: reason,
              preview,
              file,
            },
          ].slice(-8),
        );
        if (reason) continue;
        uploadItem(file, key, patch, watch);
      }
    },
    [patch, watch],
  );
}

function useLinks({ next, patch, setRows }: UploadQueue, watch: Watch) {
  return useCallback(
    async (url: string) => {
      const key = ++next.current;
      setRows((list) =>
        [
          ...list,
          { key, kind: "link" as const, name: url, size: 0, progress: 1, text: "提交中" },
        ].slice(-8),
      );
      try {
        const id = await submitLink(url);
        patch(key, { materialId: id, status: "uploaded", text: STATUS_TEXT.uploaded });
        void watch(key, id);
      } catch (failure) {
        patch(key, { error: errorText(failure), text: "没收下" });
      }
    },
    [patch, watch],
  );
}

/** 一次对话里要交给 AI 的资料：文件直传、链接提交，然后等服务端解析完。上传卡片和输入框里的附件共用 */
export function useUploads() {
  const queue = useUploadQueue();
  const { rows, setRows, patch } = queue;
  const watch = useParsing(patch);
  const addFiles = useFiles(queue, watch);
  const addLink = useLinks(queue, watch);
  const remove = useCallback(
    (key: number) => setRows((list) => list.filter((r) => r.key !== key)),
    [],
  );
  const good = rows.filter((r) => !r.error && r.status === "ready");
  const busy = rows.some((r) => !r.error && r.status !== "ready");
  function retry(key: number) {
    const row = rows.find((item) => item.key === key);
    if (!row?.error) return;
    if (row.materialId && row.status !== "failed" && row.status !== "withdrawn") {
      patch(key, { error: undefined });
      void watch(key, row.materialId);
      return;
    }
    remove(key);
    if (row.file) addFiles([row.file]);
    else if (row.kind === "link") void addLink(row.name);
  }
  return { rows, good, busy, addFiles, addLink, remove, retry };
}
