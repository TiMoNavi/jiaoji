import type { HomeEntry } from "../../entry";
export default {
  widget: ({ member, event }) => (member.role === "member" && event.ended ? {} : null),
} satisfies HomeEntry;
