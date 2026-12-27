import { EMPTY_EVENT_INFO, DEFAULT_EVENT_SETTINGS, OwnedEvent } from "@jiaoji/schema";

export const saved = OwnedEvent.parse({
  id: "4d4708cb-ae2f-499b-91fb-e22cc125bf0a",
  status: "draft",
  code: null,
  kind: "custom",
  audience: "",
  join_policy: "open",
  people_visibility: "members",
  registration_paused: false,
  join_deadline: null,
  announcement: "",
  settings: DEFAULT_EVENT_SETTINGS,
  info: { ...EMPTY_EVENT_INFO, title: "青苇创作夜", location: "青苇工坊" },
  member_count: 0,
  pending_count: 0,
  is_owner: true,
});
