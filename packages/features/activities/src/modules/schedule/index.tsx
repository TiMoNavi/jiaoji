"use client";
import type { Schedule } from "../../activity-types";
import type { SettingsPage } from "../../module-pages";
import { ScheduleEditor } from "../../manage/schedule";

export { ScheduleBlock as Member } from "../../activity-schedule";
export function Settings(props: SettingsPage<Schedule>) {
  return (
    <ScheduleEditor {...props} gates={props.items.filter((item) => item.kind === "checkin")} />
  );
}
