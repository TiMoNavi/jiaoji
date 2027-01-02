import { lazy } from "react";
import { slotFor } from "../../entries";
import type { MemberEntry, WidgetProps } from "../../entries";
const Plaza = lazy(async () => ({ default: (await import("../../../plaza")).Plaza }));
function Page({ eventId, instanceId, organizer, home, settings }: WidgetProps) {
  const canPost = home
    ? (slotFor(home, "plaza", instanceId)?.can_post ?? (!instanceId && home.plaza.can_post))
    : organizer || settings.plaza.posting === "members";
  return (
    <Plaza eventId={eventId} instanceId={instanceId} organizer={organizer} canPost={canPost} />
  );
}
export default {
  Page,
  publicMessage: true,
  report: { kind: "post", label: "广场帖子" },
  invitation: {
    position: "first",
    locked: "广场是本场活动的成员交流的地方：发图文、评论、点赞，主办方的通知也会放在这里。",
  },
} satisfies MemberEntry;
