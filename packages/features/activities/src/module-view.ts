import type { ActivityKind, ActivityView, NativeKind, NotificationTarget } from "@jiaoji/schema";
import { displays } from "./generated/extensions/pages";

export type Display<A extends ActivityView> = {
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

const descriptions: { [K in NativeKind]: Display<Extract<ActivityView, { kind: K }>> } = displays;
export function displayOf(kind: ActivityKind): Display<ActivityView> {
  return descriptions[kind] as Display<ActivityView>;
}
