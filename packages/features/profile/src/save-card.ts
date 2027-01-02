"use client";

import type { ProfileData } from "./profile-data";
import { fetchVisitorImage, visitorFallback } from "@jiaoji/api-client";
import { confirmPublication, type Publication } from "./publication";

const font = (size: number, weight = 400) =>
  `${weight} ${size}px "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`;

function background(context: CanvasRenderingContext2D) {
  context.fillStyle = "#fbfaff";
  context.fillRect(0, 0, 1280, 720);
  const glow = (x: number, y: number, color: string) => {
    const light = context.createRadialGradient(x, y, 0, x, y, 640);
    light.addColorStop(0, color);
    light.addColorStop(1, "rgba(255,255,255,0)");
    context.fillStyle = light;
    context.fillRect(0, 0, 1280, 720);
  };
  glow(1180, 40, "rgba(150,125,255,0.45)");
  glow(160, 760, "rgba(182,242,56,0.55)");
  glow(640, -80, "rgba(255,112,200,0.3)");

  // 上下两根两头淡出的细线
  const rule = (y: number) => {
    const ink = context.createLinearGradient(70, 0, 1210, 0);
    ink.addColorStop(0, "rgba(123,92,255,0)");
    ink.addColorStop(0.2, "rgba(123,92,255,0.7)");
    ink.addColorStop(0.5, "rgba(63,169,255,0.8)");
    ink.addColorStop(0.8, "rgba(255,98,189,0.7)");
    ink.addColorStop(1, "rgba(255,98,189,0)");
    context.fillStyle = ink;
    context.fillRect(70, y, 1140, 2);
  };
  rule(120);
  rule(588);
}

function identity(context: CanvasRenderingContext2D, data: ProfileData, image: ImageBitmap) {
  const edge = Math.min(image.width, image.height);
  context.save();
  context.beginPath();
  context.arc(154, 238, 58, 0, Math.PI * 2);
  context.clip();
  context.drawImage(
    image,
    (image.width - edge) / 2,
    (image.height - edge) / 2,
    edge,
    edge,
    96,
    180,
    116,
    116,
  );
  context.restore();
  context.textAlign = "left";
  context.textBaseline = "alphabetic";
  context.fillStyle = "#13111c";
  context.font = font(48, 700);
  context.fillText(data.name, 240, 230, 944);
}

function keywords(context: CanvasRenderingContext2D, data: ProfileData) {
  // 关键词之间用一根短竖线隔开
  context.font = font(28);
  let x = 240;
  [...new Set([data.role, ...data.tags])]
    .filter(Boolean)
    .slice(0, 3)
    .forEach((word, i) => {
      if (i > 0) {
        context.fillStyle = "rgba(90,70,180,0.3)";
        context.fillRect(x + 16, 258, 2, 26);
        x += 34;
      }
      context.fillStyle = "#6f6990";
      context.fillText(word, x, 281);
      x += context.measureText(word).width;
    });
}

function description(context: CanvasRenderingContext2D, data: ProfileData) {
  // 中文一个字一个字地换行
  const lines: string[] = [""];
  context.font = font(54, 600);
  context.fillStyle = "#13111c";
  for (const char of data.offers?.[0] ?? data.opening ?? data.name) {
    if (context.measureText(lines[lines.length - 1] + char).width > 1080) lines.push("");
    lines[lines.length - 1] += char;
  }
  lines
    .slice(0, 2)
    .forEach((line, i) =>
      context.fillText(
        i === 1 && lines.length > 2 ? `${line.slice(0, -1)}…` : line,
        96,
        408 + i * 78,
      ),
    );
}

function download(data: ProfileData, image: ImageBitmap) {
  const canvas = document.createElement("canvas");
  canvas.width = 1280;
  canvas.height = 720;
  const context = canvas.getContext("2d");
  if (!context) return false;
  background(context);
  identity(context, data, image);
  keywords(context, data);
  description(context, data);
  context.fillStyle = "#8a85a8";
  context.font = font(24);
  context.fillText("交集", 96, 652);

  const link = document.createElement("a");
  link.href = canvas.toDataURL("image/png");
  link.download = `交集-${data.name}.png`;
  link.click();
  return true;
}

async function avatar(path: string) {
  const bytes = await fetchVisitorImage(path);
  const image = bytes ? await createImageBitmap(bytes).catch(() => null) : null;
  if (!image && path !== visitorFallback) {
    const fallback = await fetchVisitorImage(visitorFallback);
    if (fallback) return createImageBitmap(fallback);
  }
  return image;
}

// 两次读取之间图片许可、公开开关和发布内容都可能变化。只让经最终核验的数据进画布。
export async function saveCardImage(card: Publication) {
  const image = await avatar(card.data.avatar ?? visitorFallback);
  if (!image) return "failed";
  try {
    const current = await confirmPublication(card);
    if (!current) return "expired";
    return download(current.data, image) ? "saved" : "failed";
  } finally {
    image.close();
  }
}
