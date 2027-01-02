import type { ProfileDirective } from "../directives";
import type { DraftView } from "../use-draft";

export type Actions = { apply: (next: DraftView) => void };
export type Ask = Extract<ProfileDirective, { tool: "ui.ask" }>["args"];
export type Confirm = Extract<ProfileDirective, { tool: "ui.confirm_facts" }>["args"];
export type Preview = Extract<ProfileDirective, { tool: "ui.show_preview" }>["args"];

export type AvatarConfirmation = Extract<ProfileDirective, { tool: "ui.confirm_avatar" }>["args"];
