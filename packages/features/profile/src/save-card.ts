"use client";

import { type Publication, type ShareSource } from "./publication";
import { inlinePhotos } from "./export/photos";
import { renderPng } from "./export/png";
import { currentDetails, readDetails, type ShareDetails } from "./export/details";
import type { ShareChoices } from "./export/options";

export type Surface = {
  profile: Publication["profile"];
  details: ShareDetails;
  ready: (node: HTMLDivElement | null) => void;
};
type Display = (surface: Surface) => void;
export type Proof = { file: File; details: ShareDetails };

function mount(profile: Surface["profile"], details: ShareDetails, display: Display) {
  return new Promise<HTMLElement>((resolve) =>
    display({
      profile,
      details,
      ready: (node) => {
        if (node) resolve(node);
      },
    }),
  );
}

// 图像只来自再次核准的访客版和本人选中的联系方式，不复制当前页面的个人资料。
export async function prepareCardImage(
  source: ShareSource,
  choices: ShareChoices,
  display: Display,
  signal: AbortSignal,
) {
  const details = await readDetails(source, choices, signal);
  if (!details) return "expired";
  const profile = await inlinePhotos(details.card).catch(() => null);
  if (!profile) return "photo";
  signal.throwIfAborted();
  const root = await mount(profile, details, display);
  const bytes = await renderPng(root).catch(() => null);
  if (!bytes) return "image";
  signal.throwIfAborted();
  if (!root.isConnected || !(await currentDetails(details, signal))) return "expired";
  const file = new File([bytes], "交集-" + details.card.data.name + ".png", { type: "image/png" });
  return { file, details };
}

function download(file: File) {
  const link = document.createElement("a");
  link.download = file.name;
  link.href = URL.createObjectURL(file);
  try {
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    // 手机浏览器在点击处理结束后才开始读取文件。
    window.setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
  }
}

export function canSend(file: File) {
  try {
    return typeof navigator.share === "function" && navigator.canShare?.({ files: [file] });
  } catch {
    return false;
  }
}

// 只交付本人已经看过的文件。即使刚刚换版，也不能把另一份内容悄悄重画后发出去。
export async function saveCardImage(proof: Proof, native: boolean, signal: AbortSignal) {
  if (!(await currentDetails(proof.details, signal))) return "expired";
  signal.throwIfAborted();
  if (!native) {
    download(proof.file);
    return "saved";
  }
  try {
    await navigator.share({ files: [proof.file] });
    return "native";
  } catch (error) {
    return (error as Error).name === "AbortError" ? "cancelled" : "unavailable";
  }
}
