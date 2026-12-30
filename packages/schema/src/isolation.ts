import { z } from "zod";
import { Uuid } from "./common";
import { windowDigests } from "./generated/extensions/catalog";

export type WindowPermission =
  | "event.title"
  | "event.time"
  | "event.phase"
  | "self.nickname"
  | "self.avatar"
  | "records.read"
  | "records.write"
  | "notify.request"
  | "theme";
export interface WindowDescription {
  protocol: 1;
  surface: "widget" | "block";
  permissions: readonly WindowPermission[];
}

/** 权限随构件和说明逐版核准，换代码或改声明后，旧版同意书不能复用。 */
export const WindowApproval = z.strictObject({
  version: z.int().positive(),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
});
export type WindowApproval = z.infer<typeof WindowApproval>;

export function windowDigest(kind: string): string | undefined {
  const values: Record<string, string> = windowDigests;
  return Object.hasOwn(values, kind) ? values[kind] : undefined;
}

export interface AutomationDescription {
  operation: "summary";
  sources: readonly ["organizer.notes"];
  actor: "organizer";
  audience: "organizer";
  maximumFen: number;
  publish: "confirm";
}

// 一次外部请求记一笔。内容校验失败后的第二次请求要重新预留。
export const AUTOMATION_ATTEMPT_FEN = 10;

const revision = z.string().min(1).max(256);
export const AutomationAccess = z
  .strictObject({
    event_id: Uuid,
    activity_id: Uuid,
    user_id: Uuid,
    kind: z.string().regex(/^[a-z][a-z0-9_]{0,31}$/),
    version: z.int().nonnegative(),
    charge: z.boolean(),
    expected_revision: revision.optional(),
  })
  .refine((input) => !input.charge || !!input.expected_revision, "请先核对当前权限");
export type AutomationAccess = z.infer<typeof AutomationAccess>;
export const AutomationPermit = z.strictObject({ revision });
export type AutomationPermit = z.infer<typeof AutomationPermit>;
