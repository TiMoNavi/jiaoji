"use client";

import type { ProfileData } from "./profile-data";

/** 把简卡画成一张 16:9 的图片，让人存下来发出去。内容和屏幕上的一致。 */
export function saveCardImage(data: ProfileData) {
  const canvas = document.createElement("canvas");
  canvas.width = 1280;
  canvas.height = 720;
  const g = canvas.getContext("2d");
  if (!g) return false;
  const font = (size: number, weight = 400) =>
    `${weight} ${size}px "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`;

  g.fillStyle = "#fbfaff";
  g.fillRect(0, 0, 1280, 720);
  const glow = (x: number, y: number, color: string) => {
    const light = g.createRadialGradient(x, y, 0, x, y, 640);
    light.addColorStop(0, color);
    light.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = light;
    g.fillRect(0, 0, 1280, 720);
  };
  glow(1180, 40, "rgba(150,125,255,0.45)");
  glow(160, 760, "rgba(182,242,56,0.55)");
  glow(640, -80, "rgba(255,112,200,0.3)");

  // 上下两根两头淡出的细线
  const rule = (y: number) => {
    const ink = g.createLinearGradient(70, 0, 1210, 0);
    ink.addColorStop(0, "rgba(123,92,255,0)");
    ink.addColorStop(0.2, "rgba(123,92,255,0.7)");
    ink.addColorStop(0.5, "rgba(63,169,255,0.8)");
    ink.addColorStop(0.8, "rgba(255,98,189,0.7)");
    ink.addColorStop(1, "rgba(255,98,189,0)");
    g.fillStyle = ink;
    g.fillRect(70, y, 1140, 2);
  };
  rule(120);
  rule(588);

  g.fillStyle = "#5b3df5";
  g.beginPath();
  g.arc(154, 238, 58, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#ffffff";
  g.font = font(52, 700);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(data.name.slice(-1), 154, 241);

  g.textAlign = "left";
  g.textBaseline = "alphabetic";
  g.fillStyle = "#13111c";
  g.font = font(48, 700);
  g.fillText(data.name, 240, 230);

  // 关键词之间用一根短竖线隔开
  g.font = font(28);
  let x = 240;
  [...new Set([data.role, ...data.tags])]
    .filter(Boolean)
    .slice(0, 3)
    .forEach((word, i) => {
      if (i > 0) {
        g.fillStyle = "rgba(90,70,180,0.3)";
        g.fillRect(x + 16, 258, 2, 26);
        x += 34;
      }
      g.fillStyle = "#6f6990";
      g.fillText(word, x, 281);
      x += g.measureText(word).width;
    });

  // 中文一个字一个字地换行
  const lines: string[] = [""];
  g.font = font(54, 600);
  g.fillStyle = "#13111c";
  for (const char of data.offers?.[0] ?? data.opening ?? "刚到现场，还在认识大家") {
    if (g.measureText(lines[lines.length - 1] + char).width > 1080) lines.push("");
    lines[lines.length - 1] += char;
  }
  lines
    .slice(0, 2)
    .forEach((line, i) =>
      g.fillText(i === 1 && lines.length > 2 ? `${line.slice(0, -1)}…` : line, 96, 408 + i * 78),
    );

  g.fillStyle = "#8a85a8";
  g.font = font(24);
  g.fillText("交集 · 周末黑客松", 96, 652);

  const link = document.createElement("a");
  link.href = canvas.toDataURL("image/png");
  link.download = `交集-${data.name}.png`;
  link.click();
  return true;
}
