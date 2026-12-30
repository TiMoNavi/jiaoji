import { lazy } from "react";
import type { MemberEntry } from "../../entries";
const Feedback = lazy(async () => ({ default: (await import("../../feedback")).Feedback }));
export default {
  Page: ({ eventId, instanceId }) => <Feedback eventId={eventId} instanceId={instanceId} />,
  menu: true,
  participantOnly: true,
  legacy: (home) => home.ended,
} satisfies MemberEntry;
