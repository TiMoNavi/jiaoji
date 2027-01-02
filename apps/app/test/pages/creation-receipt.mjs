import assert from "node:assert/strict";
import { tsImport } from "tsx/esm/api";
import { eventId, invite, owned } from "./fixtures.mjs";

// 旧的“直接填表”回归仍用 node 启动，和现有成员主页回放共用 tsx 加载仓库契约。
const { EventCreate, EventInfo, OwnedEvent, PublishPreview, Uuid } = await tsImport(
  "@jiaoji/schema",
  import.meta.url,
);

export function reserve(input, owner, id = eventId) {
  const { request_id, template_id, kind, join_policy } = EventCreate.parse(input);
  assert.equal(input.expected_user_id, owner);
  assert(Uuid.safeParse(request_id).success && template_id);
  return OwnedEvent.parse({
    ...owned,
    id,
    template_id,
    kind,
    join_policy,
    info: EventInfo.parse(input),
    status: "draft",
    code: null,
    audience: "",
    announcement: "",
    member_count: 0,
    pending_count: 0,
  });
}

export function publish(draft, input, creation, receipt = null) {
  assert(draft.status === "draft" || draft.status === "published");
  assert.equal(draft.is_owner, true);
  const preview = PublishPreview.parse(input);
  assert.deepEqual(preview, {
    expected_user_id: creation.expected_user_id,
    request_id: creation.request_id,
    template_id: draft.template_id,
    join_policy: draft.join_policy,
    info: draft.info,
    registration: { form_version: 0, roster_receipt: receipt },
  });
  if (draft.status === "published") return draft;
  return OwnedEvent.parse({ ...draft, status: "published", code: invite.code });
}

export const emptyRoster = () => ({
  admits: true,
  entries: [],
  methods: [],
  total: 0,
  claimed: 0,
  awaiting: 0,
});
