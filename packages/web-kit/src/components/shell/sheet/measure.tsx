"use client";

import { clamp } from "../layout/limits";
import type { ShellCellStyle } from "../canvas/content";

let measureCtx: CanvasRenderingContext2D | null = null;

/** A column wide enough for what's in it – what a double-click on its edge does */
export const fitWidth = (texts: { text: string; bold: boolean }[], font: string, min = 40) => {
  measureCtx ??= document.createElement("canvas").getContext("2d");
  const w = (t: string, bold: boolean) => {
    if (!measureCtx) return t.length * 7;
    measureCtx.font = `${bold ? 500 : 400} 12px ${font}`;
    return measureCtx.measureText(t).width;
  };
  return Math.round(clamp(Math.max(0, ...texts.map((t) => w(t.text, t.bold))) + 20, min, 320));
};

export type Clip = {
  text: string;
  raw: string[][];
  style: (ShellCellStyle | undefined)[][];
  r: number;
  c: number;
  cut: boolean;
};
