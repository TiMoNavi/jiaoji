import { lazy } from "react";
import type { MemberEntry } from "../../entries";
const Feedback = lazy(async () => ({ default: (await import("../../feedback")).Feedback }));
export default {
  Page: ({ eventId }) => <Feedback eventId={eventId} />,
  menu: true,
  participantOnly: true,
  legacy: (home) => home.ended,
} satisfies MemberEntry;
