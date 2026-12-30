import { lazy } from "react";
import type { MemberEntry } from "../../entries";
const Album = lazy(async () => ({ default: (await import("../../../album")).Album }));
export default {
  Page: ({ eventId }) => <Album eventId={eventId} />,
  menu: true,
  legacy: (home) => home.plaza.album,
  invitation: { position: "last", locked: "相册汇集了大家在广场里分享的照片。" },
} satisfies MemberEntry;
