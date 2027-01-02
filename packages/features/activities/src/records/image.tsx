"use client";
import { useState } from "react";
import { useRead } from "../manage/commands";
import { activityPath } from "../manage/network";
import type { RecordActivity } from "./view";

type ImageProps = { eventId: string; activity: RecordActivity; preview?: boolean };

function picture(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 131094 &&
    /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(value)
  );
}

export function RecordImage({ eventId, activity, preview }: ImageProps) {
  const path =
    activityPath(eventId, activity.id) +
    (preview ? "/preview" : "/image") +
    "?v=" +
    activity.version;
  const { value, error, retry } = useRead<{ image: string }>(path);
  if (!value && !error) return <p role="status">正在读取配图…</p>;
  if (!picture(value?.image))
    return (
      <div role="alert" className="ac-actions">
        <span>{error || "配图暂时打不开"}</span>
        <button type="button" className="ac-link" onClick={retry}>
          重试
        </button>
      </div>
    );
  return <img className="record-image" src={value.image} alt={activity.title + "的配图"} />;
}

async function checkSource(file: File) {
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const ascii = String.fromCharCode(...head);
  const valid =
    (file.type === "image/png" && ascii.startsWith("\x89PNG\r\n\x1a\n")) ||
    (file.type === "image/jpeg" && ascii.startsWith("\xff\xd8\xff")) ||
    (file.type === "image/webp" && ascii.startsWith("RIFF") && ascii.endsWith("WEBP"));
  if (!valid || file.size > 8 * 1024 * 1024)
    throw new Error("请选择 8 MB 以内的 JPG、PNG 或 WebP 图片。");
}

function reduced(bitmap: ImageBitmap) {
  if (bitmap.width * bitmap.height > 33_554_432) throw new Error("图片尺寸太大，请裁小后重试。");
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("当前浏览器无法处理图片，请换一个浏览器重试。");
  for (let side = 1024; side >= 96; side = Math.floor(side * 0.75)) {
    const ratio = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const image = canvas.toDataURL("image/png");
    if (picture(image)) return image;
  }
  throw new Error("压缩后图片仍太大，请裁小后重试。");
}

export async function localImage(file: File) {
  await checkSource(file);
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("这张图片无法打开，请重新选择。");
  });
  try {
    return reduced(bitmap);
  } finally {
    bitmap.close();
  }
}

type Editor = ImageProps & {
  image?: string;
  change: (value?: string) => void;
  pending: (busy: boolean) => void;
};

export function ImageEditor({ eventId, activity, image, change, pending }: Editor) {
  const [error, setError] = useState("");
  async function select(file: File) {
    pending(true);
    setError("");
    try {
      change(await localImage(file));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "请重新选择图片");
    } finally {
      pending(false);
    }
  }
  return (
    <section className="record-stack">
      {image === "stored" && <RecordImage {...{ eventId, activity }} preview />}
      {picture(image) && <img className="record-image" src={image} alt="待保存的配图" />}
      <label className="record-field">
        配图
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void select(file);
          }}
        />
        <small>选本地图片，最多 8 MB。保存前会缩小至 96 KB 以内。</small>
      </label>
      {image && (
        <button type="button" className="ap-link" onClick={() => change()}>
          移除配图
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
