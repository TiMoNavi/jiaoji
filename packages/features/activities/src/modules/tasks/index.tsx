"use client";
import type { Tasks } from "../../activity-types";
import type { SettingsPage } from "../../module-pages";
import { TasksSettings } from "../../play/task-settings";
import { patchActivity } from "../../manage/network";

export { TasksBlock as Member } from "../../activity-play";
export function Settings(props: SettingsPage<Tasks>) {
  return (
    <TasksSettings
      {...props}
      onSaveConfig={(config) =>
        props.run(() => patchActivity(props.eventId, props.activity, { config }))
      }
    />
  );
}
