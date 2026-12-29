"use client";
import type { Board } from "../../activity-types";
import type { SettingsPage } from "../../module-pages";
import { BoardSettings } from "../../manage/projects";

export { BoardBlock as Member } from "../../activity-teams";
export function Settings(props: SettingsPage<Board>) {
  return <BoardSettings {...props} teams={props.items.filter((item) => item.kind === "team")} />;
}
