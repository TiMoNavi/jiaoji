import type { UiDirective } from "@jiaoji/schema";

const PROFILE_TOOLS = [
  "ui.ask",
  "ui.confirm_facts",
  "ui.show_preview",
  "ui.open_contact_settings",
  "ui.confirm_avatar",
] as const;

/** 画像访谈里的界面指令：选项卡、确认卡、预览卡、联系方式入口 */
export type ProfileDirective = Extract<UiDirective, { tool: (typeof PROFILE_TOOLS)[number] }>;
export const isProfileDirective = (d: { tool?: unknown }): d is ProfileDirective =>
  PROFILE_TOOLS.includes(d.tool as never);
