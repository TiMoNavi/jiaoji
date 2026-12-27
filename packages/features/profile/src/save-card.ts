"use client";

import { confirmPublication, type Publication } from "./publication";
import { inlinePhotos } from "./export/photos";
import { renderPng } from "./export/png";

type Mount = (profile: Publication["profile"]) => Promise<HTMLElement>;

function download(bytes: Blob, name: string) {
  const link = document.createElement("a");
  link.download = `交集-${name}.png`;
  link.href = URL.createObjectURL(bytes);
  try {
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    // 手机浏览器在点击处理结束后才开始读取文件。
    window.setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
  }
}

// 只装入本次操作刚取到的匿名版，排版和编码期间若已撤回或换版，则丢弃整张图。
export async function saveCardImage(card: Publication, mount: Mount, signal: AbortSignal) {
  const profile = await inlinePhotos(card).catch(() => null);
  if (!profile) return "photo";
  signal.throwIfAborted();
  const root = await mount(profile);
  const bytes = await renderPng(root).catch(() => null);
  if (!bytes) return "image";
  signal.throwIfAborted();
  const current = await confirmPublication(card);
  if (!current || signal.aborted || !root.isConnected) return "expired";
  download(bytes, current.data.name);
  return "saved";
}
