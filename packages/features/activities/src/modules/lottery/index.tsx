"use client";
import type { Lottery } from "../../activity-types";
import type { SettingsPage } from "../../module-pages";
import { LotterySettings } from "./settings";
import { patchActivity } from "../../manage/network";
import { sourcesFor } from "../../resource-links";
export { LotteryBlock as Member } from "./member";
export function Settings(props: SettingsPage<Lottery>) {
  return (
    <LotterySettings
      {...props}
      onSave={(change) => props.run(() => patchActivity(props.eventId, props.activity, change))}
      checkins={sourcesFor(props.items, "attendees")}
      taskLists={sourcesFor(props.items, "completions")}
    />
  );
}
