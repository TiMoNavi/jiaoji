import assert from "node:assert/strict";
import { ProfileContactSection } from "@jiaoji/schema";
import { eventId } from "../fixtures.mjs";

export function contactPath(peer, handle) {
  const key = handle ? encodeURIComponent(handle) : "by-id/" + peer;
  return "/profiles/" + key + "/contacts";
}

// 同场推荐按编号取，来信先按主页名取。申请获批后的第一次复核仍可能从旧入口发起。
export function eventContacts(url, { viewer, peer, profile, state, grant, channels }) {
  const path = url.pathname.slice("/api".length);
  assert.equal(url.search, "?event_id=" + eventId);
  const byHandle = contactPath(peer, profile.owner.handle);
  const byId = contactPath(peer);
  if (state === "friend") assert(path === byId || path === byHandle);
  else assert.equal(path, state === "incoming" ? byHandle : byId);
  assert.notEqual(viewer, peer);
  assert.equal(!!channels, state === "friend");
  const pending = state === "outgoing" || state === "incoming";
  assert.equal(!!grant, pending || state === "friend");
  return ProfileContactSection.parse({
    viewer_id: viewer,
    peer_id: peer,
    pub_no: profile.meta.publishedNo,
    event_id: eventId,
    state,
    ...(grant && { grant_id: grant }),
    ...(pending && { supplemented: false }),
    items: channels ?? [{ kind: "email" }],
  });
}

function subject(state, path) {
  // 星球和刷卡签发的编号不同，只能使用实际核对过的同一人。
  for (const key of state.lookups.toReversed()) {
    const detail = state.data.details.get(key) ?? state.planet?.issued.get(key)?.detail;
    if (detail && contactPath(detail.brief.id) === path) return detail;
  }
  assert.fail("尚未核对该成员的画像");
}

export function meetingContacts(state, { url, path, role }, shared) {
  assert(state.published && state.membership === "active" && !state.event.home.ended);
  const { owner, peer } = state.people;
  const received = role === "peer";
  if (received) assert(state.application && state.received);
  const person = received ? undefined : subject(state, path);
  const target = received ? owner.id : person.brief.id;
  if (state.application) assert.equal(state.application.target_id, peer.id);
  if (state.application && !received) assert.equal(target, state.application.target_id);
  const pending = received ? "incoming" : "outgoing";
  return eventContacts(url, {
    viewer: received ? peer.id : owner.id,
    peer: target,
    profile: received ? state.data.publicPage.profile : person.page,
    state: state.accepted ? "friend" : state.application ? pending : "available",
    grant: state.application && state.grant,
    channels: shared?.channels,
  });
}

export async function checkMasked(panel, ended = false) {
  const section = panel.locator(".profile-paper[data-live-contact] #contact");
  await section.locator("#contact-heading").waitFor({ state: "attached" });
  if (ended) {
    await panel.locator(".jj-contact-bar").getByRole("alert").waitFor();
    assert.equal(await section.locator(".contact-links").count(), 0);
  } else {
    const label = section.locator(".contact-links button[data-locked]");
    await label.waitFor({ state: "attached" });
    assert.equal(await label.textContent(), "邮箱：同意后可看");
    assert.equal(await section.locator(".contact-links li").count(), 1);
  }
  assert.equal(await section.locator(".contact-portrait").count(), 1);
  assert.equal(await section.locator(".qr-list,a,button:not([data-locked])").count(), 0);
  assert.doesNotMatch(
    await panel.innerHTML(),
    /@exchange\.example\.test|%40exchange\.example\.test|\/contacts\/images\/|ticket=/iu,
  );
}

// 只核销本次模拟失败的接口、地址和状态码，其他控制台错误照常报错。
export function expectedFailure({ page, errors }, address, status) {
  let count = 0;
  page.on("response", (response) => {
    if (
      response.url() === address &&
      response.status() === status &&
      response.request().method() === "POST"
    )
      count++;
  });
  page.on("console", (message) => {
    if (!count || message.type() !== "error" || message.location().url !== address) return;
    const code = message.text().match(/^Failed to load resource:.*\b(409|503)\b/);
    if (Number(code?.[1]) !== status) return;
    const index = errors.lastIndexOf("控制台错误 " + message.text().slice(0, 120));
    assert(index >= 0);
    errors.splice(index, 1);
    count--;
  });
}
