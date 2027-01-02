import type { CSSProperties } from "react";
import {
  artworkFor,
  templateStepProp,
  findBlock,
  type EventArtwork,
  type EventPhase,
  type EventTemplateId,
} from "@jiaoji/schema";

/** 图片名来自项目内的说明，只解析同源的单个文件名。 */
export function artURL(name: string) {
  const safe = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,49}$/.test(name);
  return `/sky/${safe ? name : "extra-puff"}.webp`;
}

export function skyStyle(art: EventArtwork = artworkFor()): CSSProperties {
  const [top, middle, end] = art.colors;
  return { "--sky-top": top, "--sky-middle": middle, "--sky-end": end } as CSSProperties;
}

export function blockProp(kind: string) {
  return findBlock(kind)?.prop ?? "cube";
}

export function phaseProp(
  templateId: EventTemplateId | null | undefined,
  phase: Pick<EventPhase, "id" | "guide">,
) {
  const prop = templateId && templateStepProp(templateId, phase.id);
  return prop ?? blockProp(phase.guide?.button.target ?? "");
}
