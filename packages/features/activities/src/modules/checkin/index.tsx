"use client";
import type { Checkin } from "../../activity-types";
import type { SettingsPage } from "../../module-pages";
import { CheckinBoard } from "../../manage/checkin";

export { CheckinBlock as Member } from "../../activity-schedule";
export function Settings(props: SettingsPage<Checkin>) {
  return (
    <CheckinBoard {...props} schedules={props.items.filter((item) => item.kind === "schedule")} />
  );
}
