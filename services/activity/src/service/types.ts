import type { Db } from "@jiaoji/db";
import type { activities } from "../db";
import type { ModuleContext } from "../framework";
import type {
  EVENT_INTERNAL,
  EventGate,
  WidgetEntry,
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
export type ActivityEvents = Pick<InternalApi<typeof EVENT_INTERNAL>, "gates"> & {
  /** 只由同进程的活动宿主提供，事务句柄不属于网络契约。 */
  lockedGate?: (tx: Transaction, eventId: string) => Promise<EventGate>;
  /** 仅在已核对的建队起草中引用当前活动的公开介绍。 */
  draftBrief?: (eventId: string) => Promise<string | undefined>;
  /** 用本场的实际配置核对评价来源，无需把管理设置传给别的宿主。 */
  widgetEntries?: (eventId: string, tx?: Transaction) => Promise<WidgetEntry[]>;
};

/** 身份和名单归报名服务 */
type SignupApi = InternalApi<typeof SIGNUP_INTERNAL>;
export type ActivitySignups = {
  [K in "standing" | "roster"]: (
    input: Parameters<SignupApi[K]>[0],
    tx?: Transaction,
  ) => ReturnType<SignupApi[K]>;
};
