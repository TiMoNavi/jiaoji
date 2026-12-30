import type { ActivityView } from "@jiaoji/schema";

export type Schedule = Extract<ActivityView, { kind: "schedule" }>;
export type Checkin = Extract<ActivityView, { kind: "checkin" }>;
export type Team = Extract<ActivityView, { kind: "team" }>;
export type Board = Extract<ActivityView, { kind: "board" }>;
export type Contest = Extract<ActivityView, { kind: "contest" }>;
export type Tasks = Extract<ActivityView, { kind: "tasks" }>;
export type Lottery = Extract<ActivityView, { kind: "lottery" }>;

/** 做一件事、刷新列表、出错时提示 */
export type Run = (task: () => Promise<unknown>) => Promise<boolean>;

export type MemberContext = {
  peopleEnabled?: boolean;
  eventId: string;
  code: string;
  timeZone: string;
  ended: boolean;
  participant: boolean;
  organizer: boolean;
  onsite: boolean;
  items: ActivityView[];
  onChange: () => Promise<unknown>;
};
export type BlockProps<A extends ActivityView> = MemberContext & { activity: A };
