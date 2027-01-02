import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { consentSample, eventId } from "../fixtures.mjs";
import { accountFor, profileFor } from "./profiles.mjs";
import { applicationWrite, grantMatch } from "./discover-requests.mjs";
import { drafts, topics } from "./discover-topics.mjs";

function currentReader(mine) {
  const account = accountFor("simple");
  const pagePath = "/api/profiles/" + account.handle + "/page";
  const member = {
    "/api/account/me": { ...account, status: "active" },
    "/api/me": account,
    "/api/account/consents": consentSample(account),
    "/api/events": { joined: [{ id: eventId, state: "active" }] },
    [pagePath]: { profile: mine },
  };
  const home = {
    event_id: eventId,
    profile: { state: "published" },
    recommend: { state: "available" },
  };
  const fixture = { member, pagePath, event: { home } };
  grantMatch(fixture);
  return fixture;
}

function example() {
  const mine = profileFor("simple", "owner");
  const peer = profileFor("rich", "event");
  const offer = peer.facts.find((fact) => fact.role === "offer");
  offer.text = offer.data.description = "我可以帮你看路径草图。";
  const fixture = currentReader(mine);
  const key = randomUUID();
  const brief = { id: accountFor("rich").id, recommendation_id: key };
  const need = {
    id: randomUUID(),
    version: 1,
    text: "想找人帮我看路径草图",
    visibility: "members",
    status: "active",
  };
  const state = {
    mine,
    peer,
    test: fixture,
    approvedRecommendation: key,
    checks: [key],
    sent: [],
    failures: [],
    records: new Map([[key, { brief, page: structuredClone(peer) }]]),
    needs: { writable: true, items: [need] },
  };
  const source = { event_id: eventId, target_id: brief.id, recommendation_id: key };
  return { state, source, home: fixture.event.home, member: fixture.member, need, offer };
}

const invalid = {
  撤权: ({ state }) => {
    state.revoked = true;
  },
  核对失败: ({ state }) => {
    state.checkUnavailable = true;
  },
  仅有尝试记录: ({ state }) => {
    state.approvedRecommendation = undefined;
  },
  已结束: ({ home }) => {
    home.ended = true;
  },
  未发布: ({ home }) => {
    home.profile.state = "draft";
  },
  已离场: ({ member }) => {
    member["/api/events"].joined = [];
  },
  取消授权: ({ member }) => {
    member["/api/account/consents"].consents = [];
  },
  需要不再公开: ({ need }) => {
    need.visibility = "recommendation_only";
  },
  旧版需要: ({ need }) => {
    need.version++;
  },
  对方修改原话: ({ offer }) => {
    offer.text = "暂时不能帮忙。";
  },
  本人取消引用: ({ state }) => {
    state.mine.facts[0].aiUse = ["build"];
  },
};

for (const [name, invalidate] of Object.entries(invalid)) {
  test(name + "后不能复用已核对的话题或起草", () => {
    const fixture = example();
    const { source, state } = fixture;
    const read = () => applicationWrite(state, "POST", topics, source);
    const { automatic, revision } = read();
    const input = { ...source, topic: automatic, revision, variant: 0 };
    const draft = () => applicationWrite(state, "POST", drafts, input);
    assert.equal(draft().error.code, "unavailable");
    assert.equal(read().revision, revision);
    invalidate(fixture);
    assert.throws(read, assert.AssertionError);
    assert.throws(draft, assert.AssertionError);
    assert.equal(state.topic.attempts.length, 1);
    assert.deepEqual(state.sent, []);
  });
}
