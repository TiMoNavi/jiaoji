"use client";
import type { Board } from "../../activity-types";
import type { SettingsPage } from "../../module-pages";
import { BoardSettings } from "./settings";
import { sourcesFor } from "../../resource-links";

export { BoardBlock as Member } from "./member";
export function Settings(props: SettingsPage<Board>) {
  return <BoardSettings {...props} teams={sourcesFor(props.items, "teams")} />;
}
