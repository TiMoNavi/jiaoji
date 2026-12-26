"use client";

import type { IconSvgElement } from "@hugeicons/react";
import type { SetupGroup } from "@/components/aui/setup-guide-clean";

export type ShellNavItem = {
  label: string;
  icon: IconSvgElement;
  /** Small number at the end, e.g. unread items */
  count?: number;
  /** 交集：缩进的小一号子行（不带图标块），用来挂在上一行下面，比如某个模块的对话历史 */
  sub?: boolean;
  /** Optional action shown at the end of a history row. */
  onDelete?: () => void;
  /** 交集：整行变成一张高一点的彩色卡片（kicker 是小标签，meta 是下面一行，live 时标签带亮点）；label 仍是名字和高亮的依据 */
  feature?: { kicker: string; meta?: string; live?: boolean };
};

/** A labelled list under the menu – replaces Projects when given */
export type ShellGroup = {
  label: string;
  items: ShellNavItem[];
  /** Text shown while the list is empty */ empty?: string;
};

export const defaultNav: ShellNavItem[] = [];

export const defaultProjects: string[] = [];

export const defaultSetup: SetupGroup[] = [];
