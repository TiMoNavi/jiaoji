import { z } from "zod";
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
  sources: readonly ("event.title" | "event.description" | "organizer.notes")[];
  actor: "organizer";
  audience: "organizer";
  maximumFen: number;
  publish: "confirm";
}
