"use client";

import { ActivityPanel } from "@jiaoji/feature-activities/activity-panel";
import { MemberHomePage, type EntranceProps } from "@jiaoji/feature-event/member-home";

export function Participant(props: EntranceProps) {
  return (
    <MemberHomePage
      key={props.eventId}
      {...props}
      renderActivities={(kind, preferredId, timeZone, ended, exitOnly, peopleEnabled) => (
        <ActivityPanel
          code={props.event.code}
          eventId={props.eventId}
          kind={kind}
          preferredId={preferredId}
          timeZone={timeZone}
          endsAt={props.event.info.ends_at}
          ended={ended}
          exitOnly={exitOnly}
          peopleEnabled={peopleEnabled}
        />
      )}
    />
  );
}
