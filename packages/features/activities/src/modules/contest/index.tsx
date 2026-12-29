"use client";
import type { Contest } from "../../activity-types";
import type { SettingsPage } from "../../module-pages";
import { ContestSettings } from "../../contest/settings";

export { ContestBlock as Member } from "../../activity-contest";
export function Settings(props: SettingsPage<Contest>) {
  return (
    <ContestSettings {...props} boards={props.items.filter((item) => item.kind === "board")} />
  );
}
