import type { Db } from "@jiaoji/db";
import type { activities } from "../db";
import type { ModuleContext } from "../framework";
import type {
  EVENT_INTERNAL,
  EventRole,
  FILE_INTERNAL,
  InternalApi,
  SIGNUP_INTERNAL,
} from "@jiaoji/schema";

export type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type Row = typeof activities.$inferSelect;

export type Viewer = ModuleContext<unknown, unknown>["actor"];

export type Snapshot = {
  actor: Viewer;
  rows: Row[];
  members: { roles: Map<string, EventRole>; admissions: Map<string, string> };
};

/** 附件的字节和记录归 file 服务 */
export type ActivityFiles = Pick<
  InternalApi<typeof FILE_INTERNAL>,
  | "reserve"
  | "upload"
  | "inspect"
  | "complete"
  | "cancel"
  | "list"
  | "link"
  | "remove"
  | "removeScope"
>;

/** 结束时间归 event 服务 */
export type ActivityEvents = Pick<InternalApi<typeof EVENT_INTERNAL>, "gates">;

/** 身份和名单归报名服务 */
export type ActivitySignups = Pick<InternalApi<typeof SIGNUP_INTERNAL>, "standing" | "roster">;
