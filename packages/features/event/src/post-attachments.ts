import { useEffect, useRef, useState } from "react";
import { errorText } from "@jiaoji/api-client";
import { POST_IMAGES_MAX, UploadedImage, type EventPost } from "@jiaoji/schema";
import { imageUrl, prepareImage, uploadImage } from "./plaza-api";

export type Attachment = {
  key: number;
  preview: string;
  status: "uploading" | "done" | "error";
  image?: UploadedImage;
  message?: string;
};

type Pending = { file: File; preview: string; controller: AbortController };

function release(item: Pending) {
  item.controller.abort();
  URL.revokeObjectURL(item.preview);
}

function useAttachments(eventId: string, post?: EventPost, instanceId?: string) {
  const pending = useRef(new Map<number, Pending>());
  const counter = useRef(post?.images.length ?? 0);
  const [files, setFiles] = useState<Attachment[]>(() =>
    (post?.images ?? []).map((image, index) => ({
      key: index,
      preview: imageUrl(eventId, image.id, instanceId),
      status: "done",
      image,
    })),
  );
  useEffect(() => {
    const uploads = pending.current;
    return () => {
      uploads.forEach(release);
      uploads.clear();
    };
  }, []);
  function remove(key: number) {
    const item = pending.current.get(key);
    if (item) release(item);
    pending.current.delete(key);
    setFiles((current) => current.filter((file) => file.key !== key));
  }
  return { eventId, instanceId, files, setFiles, remove, pending, counter };
}

type Uploads = ReturnType<typeof useAttachments>;

async function transfer({ eventId, instanceId, pending, setFiles }: Uploads, key: number) {
  const item = pending.current.get(key);
  if (!item) return;
  const { signal } = item.controller;
  function update(changes: Partial<Attachment>) {
    if (signal.aborted) return;
    setFiles((files) => files.map((file) => (file.key === key ? { ...file, ...changes } : file)));
  }
  update({ status: "uploading", message: undefined });
  try {
    const resized = await prepareImage(item.file);
    if (signal.aborted) return;
    const result = UploadedImage.safeParse(await uploadImage(eventId, resized, signal, instanceId));
    if (!result.success) throw new Error("图片上传结果不完整，请重试或移除这张图。");
    update({ status: "done", image: result.data });
  } catch (failure) {
    update({ status: "error", message: errorText(failure) });
  }
}

function attach(uploads: Uploads, list: FileList | File[] | null) {
  const { counter, pending, files, setFiles } = uploads;
  const picked = Array.from(list ?? []).filter((file) => file.type.startsWith("image/"));
  if (!picked.length) return "请选择图片文件。";
  const room = POST_IMAGES_MAX - files.length;
  const queued = picked.slice(0, room).map((file) => {
    const key = ++counter.current;
    const preview = URL.createObjectURL(file);
    pending.current.set(key, { file, preview, controller: new AbortController() });
    return { key, preview, status: "uploading" as const };
  });
  // 一次加入全部占位，再逐张压缩上传。第一张传完时不会误发残缺的帖子。
  setFiles((current) => [...current, ...queued]);
  void transferBatch(uploads, queued);
  return picked.length > room ? `最多 ${POST_IMAGES_MAX} 张图，多出来的没有加。` : "";
}

async function transferBatch(uploads: Uploads, queued: Attachment[]) {
  for (const item of queued) await transfer(uploads, item.key);
}

export function usePostImages(eventId: string, post?: EventPost, instanceId?: string) {
  const uploads = useAttachments(eventId, post, instanceId);
  const { files, remove } = uploads;
  const retry = (key: number) => transfer(uploads, key);
  const select = (list: FileList | File[] | null) => attach(uploads, list);
  return { files, remove, retry, select };
}
