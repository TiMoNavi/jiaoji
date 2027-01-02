"use client";
import type { Schedule } from "../../activity-types";
import { gatesFor } from "../../manage/model";
import type { SettingsPage } from "../../module-pages";
import { ScheduleEditor } from "./settings";

export { ScheduleBlock as Member } from "./member";
export function Settings(props: SettingsPage<Schedule>) {
  return <ScheduleEditor {...props} gates={gatesFor(props.items)} />;
}
