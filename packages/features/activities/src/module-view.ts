import {
  blockDefinition,
  type ActivityKind,
  type ActivityView,
  type NotificationTarget,
} from "@jiaoji/schema";
import { displays } from "./generated/extensions/pages";

export type DeskState = {
  hasRecords: boolean;
  recordLabel: string;
  confirmLabel: string;
  pendingLabel: string;
  sessionLabel?: string;
  references?: ReadonlyMap<string, string | undefined>;
  options?: readonly { id: string; title: string }[];
  codes?: Readonly<Record<string, string>>;
  records: (task: string, zone: string, locked: boolean) => Map<string, string>;
  mark: (
    userId: string,
    done: boolean,
    task: string,
    reference?: string,
  ) => Record<string, unknown>;
};

export type Display<A extends ActivityView> = {
  desk?: { includeSelf: boolean; read: (activity: A) => DeskState };
  brief: (item: A) => string;
  detachMessage?: (item: A) => string;
  option?: (item: A) => string;
  milestones?: (item: A) => number[];
  status?: (item: A) => string | undefined;
  ended?: string;
  exit?: (item: A) => A | undefined;
  notice?: {
    address: "activity" | "target";
    unavailable: string;
    matches: (item: A, notice: NotificationTarget, active: boolean) => boolean;
  };
};

const descriptions: { [K in ActivityKind]: Display<Extract<ActivityView, { kind: K }>> } = displays;
export function displayOf(kind: ActivityKind): Display<ActivityView> {
  const definition = descriptions[kind] as Display<ActivityView>;
  if (!blockDefinition(kind).notifications.includes("activity_update")) return definition;
  return {
    ...definition,
    notice: {
      address: "activity",
      unavailable: "内容已更新或暂不可见，请回活动主页查看。",
      matches: (item, n, active) =>
        n.kind === "activity_update" &&
        active &&
        item.id === n.target_id &&
        item.version === n.version,
    },
  };
}
