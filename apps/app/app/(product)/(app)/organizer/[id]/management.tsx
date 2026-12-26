"use client";
import { ManageEvent as EventManagement } from "@jiaoji/feature-event/manage";
import { ActivityManager } from "@jiaoji/feature-activities/activity-manage";

export function ManageEvent({ id }: { id: string }) {
  return <EventManagement id={id} ActivityManager={ActivityManager} />;
}
