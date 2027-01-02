import assert from "node:assert/strict";
import { DiscoveryFeed, PersonDetail, ProfileData, matchPersonCard } from "@jiaoji/schema";
import { eventId } from "../fixtures.mjs";

// 历史证据早于刷卡版。只用同场发布页补齐展示字段，完整答复、追问、推荐理由和推荐号均沿用原记录。
export function withCards(data) {
  const details = new Map();
  for (const [id, detail] of data.details) {
    const card = matchPersonCard(detail.page, []);
    assert(card.tagline && card.work.length && card.offers.length);
    details.set(id, PersonDetail.parse({ ...detail, card }));
  }
  const feed = (source) => {
    const items = source.items.map((row) => {
      if (row.kind !== "person") return row;
      const { person } = row;
      const detail = details.get(person.recommendation_id);
      assert(person.id === detail.brief.id && person.reason === detail.brief.reason);
      return { ...row, person: { ...person, card: detail.card } };
    });
    return DiscoveryFeed.parse({ ...source, items });
  };
  return { ...data, details, feed: feed(data.feed), team: feed(data.team) };
}

function eventPage(source) {
  const profile = structuredClone(source);
  const facts = profile.facts.filter(
    (fact) =>
      fact.status === "confirmed" &&
      ["public", "members", "event"].includes(fact.audience) &&
      (!fact.eventId || fact.eventId === eventId) &&
      fact.role !== "seek" &&
      !["contact", "seeking"].includes(fact.block),
  );
  const ids = new Set(facts.map((fact) => fact.id));
  profile.layout.blocks = profile.layout.blocks
    .filter((block) => !block.hidden && !["contact", "seeking"].includes(block.type))
    .map((block) => ({
      ...block,
      factIds: block.factIds.filter((id) => ids.has(id)),
    }));
  const visible = new Set(profile.layout.blocks.flatMap((block) => block.factIds));
  profile.facts = facts.filter((fact) => visible.has(fact.id));
  return profile;
}

export function preview(state, { role, url }) {
  assert.equal(role, "member");
  const { checked } = state.data;
  const params = url.searchParams;
  assert.equal(params.get("version"), "draft");
  assert.equal(params.get("view"), "event");
  assert.equal(params.get("event_id"), eventId);
  const profile = eventPage(checked.profile);
  profile.meta = { view: "event", draftVersion: checked.draft_version };
  state.previewed = true;
  return { profile: ProfileData.parse(profile), viewer: "event", version: "draft" };
}

// 收件人看申请原文，不用公开画像拼凑理由，也不复用发件人的推荐号。
export function incoming(state, { role, url }) {
  assert(role === "peer" && state.published && state.application);
  const params = url.searchParams;
  assert.equal(params.get("event_id"), eventId);
  if (state.accepted) {
    assert(state.received);
    assert.equal(params.size, 1, "同意后不得再借用旧来信授权");
    state.friendRead = true;
  } else {
    assert.equal(params.get("grant_id"), state.grant);
    assert.equal(params.size, 2);
  }
  const { owner, publicPage } = state.data;
  const page = eventPage(publicPage.profile);
  assert(page.meta.publishedNo > 0 && page.meta.draftVersion === undefined);
  page.meta.view = "event";
  const card = matchPersonCard(page, []);
  const brief = {
    id: owner.id,
    name: owner.display_name,
    handle: owner.handle,
    tagline: card.tagline,
  };
  const detail = PersonDetail.parse({ brief, page, card, facts: [] });
  state.received = state.application.message;
  return detail;
}

export function feedback(state, { role, method, body }) {
  assert(state.accepted && state.application && role === "member");
  assert(["GET", "PUT"].includes(method));
  if (method === "PUT") {
    assert.deepEqual(body, { answer: "helpful" });
    assert.equal(state.feedback, "unknown");
    state.feedback = body.answer;
  }
  return { json: { answer: state.feedback } };
}
