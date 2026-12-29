"use client";
import type { Team } from "../../activity-types";
import type { SettingsPage } from "../../module-pages";
import { TeamSettings } from "../../manage/projects";

export { TeamBlock as Member } from "../../activity-teams";
export function Settings(props: SettingsPage<Team>) {
  return <TeamSettings {...props} />;
}
