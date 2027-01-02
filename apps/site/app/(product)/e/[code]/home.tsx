import type { ComponentProps } from "react";
import { EventHome as EventTemplate } from "@jiaoji/feature-event/event-home";
import { ActivityPanel } from "@jiaoji/feature-activities/activity-panel";

type HomeProps = Omit<ComponentProps<typeof EventTemplate>, "activityPanel">;
export function EventHome(props: HomeProps) {
  const { viewer, code } = props.event;
  const activityPanel =
    props.event.status !== "cancelled" && viewer?.event_id ? (
      <ActivityPanel eventId={viewer.event_id} code={code} />
    ) : null;
  return <EventTemplate {...props} activityPanel={activityPanel} />;
}
