import type { AssistantReader } from "../../assistant-data";

export default {
  read({ views }) {
    const own = views.filter((view) => view.kind === "checkin");
    return { checkins: own.map(({ title, data }) => ({ name: title, at: data.checked_in_at })) };
  },
} satisfies AssistantReader;
