"use client";
import type { Checkin } from "../../activity-types";
import { schedulesFor } from "../../manage/model";
import type { SettingsPage } from "../../module-pages";
import { CheckinBoard } from "./settings";

export { CheckinBlock as Member } from "./member";
export function Settings(props: SettingsPage<Checkin>) {
  return <CheckinBoard {...props} schedules={schedulesFor(props.items)} />;
}
