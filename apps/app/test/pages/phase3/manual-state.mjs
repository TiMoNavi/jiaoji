// 只对照仓库外的真实画像服务快照。虚构文件库、审核和发布账号均留在本机。
import assert from "node:assert/strict";
import { stage } from "./scenes/stage.mjs";
import {
  modelResponse,
  pictureResponse,
  materialResponse,
  uploadSamples,
} from "./manual-evidence.mjs";

function position(state, next, draft) {
  state.draft = draft;
  state.first = next;
  return { json: next };
}

function firstStep(state, { method, body }) {
  const { data, uploaded, draft, first } = state;
  if (method === "GET") {
    const materials = uploaded.filter((item) => item.kind === "file");
    return { json: { ...first, materials, draft_version: draft.draft_version } };
  }
  assert.equal(method, "PUT");
  assert.equal(draft.draft_version, body.draft_version);
  if (first === data.first) {
    assert.equal(uploaded[0].id, data.doc.id);
    assert.deepEqual(body.material_ids, [data.doc.id]);
    return position(state, data.selected, data.materialDraft);
  }
  assert.equal(first, data.selected);
  assert.deepEqual(body, { ...data.fast, draft_version: draft.draft_version });
  return position(state, data.filled, data.initial);
}

function savePhoto(state, body) {
  assert.equal(state.round, state.data.turns.length);
  const choice = state.data.chosen[state.selections];
  assert.equal(body.material_id, state.uploaded.at(-1).id);
  assert.deepEqual(body, choice.payload);
  state.draft = choice.draft;
  state.selections++;
  return { json: choice.result };
}

function confirm(state, body) {
  const { confirmations, firstNow } = state.data;
  const row = confirmations[state.confirmations++];
  assert.deepEqual(body, { facts: [row.id] });
  state.draft = row.draft;
  if (!row.draft.pending.length) state.first = firstNow;
  return { json: row.draft };
}

function publish(state, body) {
  const { data, api } = state;
  assert.equal(body.draft_version, data.checked.draft_version);
  assert.equal(body.public_page, true);
  assert.equal(state.draft.pending.length, 0);
  assert.equal(state.confirmations, data.confirmations.length);
  assert(!state.published);
  state.published = true;
  state.draft = data.final;
  state.first = data.finalStep;
  api.guest[api.pagePath] = data.publicPage;
  api.member[api.pagePath] = data.ownerPage;
  state.account.profile_published_at = data.posted.published_at;
  state.account.has_avatar = true;
  state.account.public_page = true;
  state.account.share_path = "/p/" + data.person.handle;
  api.member["/api/events/" + data.eventId + "/home"] = state.events[2].home;
  return { json: { ...data.final, ...data.posted } };
}

function profile(state, call) {
  const { path, url, method, body } = call;
  if (path.endsWith("/preview")) {
    const preview = state.data.previews[url.searchParams.get("view")];
    assert(preview);
    return { json: preview };
  }
  if (method !== "GET") assert.equal(url.searchParams.get("event_id"), state.data.eventId);
  if (path.endsWith("/first-step")) return firstStep(state, call);
  if (path.endsWith("/draft")) return { json: state.draft };
  if (method === "POST" && path.endsWith("/photos")) return savePhoto(state, body);
  if (method === "POST" && path.endsWith("/facts/confirm")) return confirm(state, body);
  if (method === "POST" && path.endsWith("/publish")) return publish(state, body);
}

function account(state, { path, method, body }) {
  if (path.endsWith("/turns")) return modelResponse(state, body);
  if (path.endsWith("/access")) {
    const { userId, eventId } = state.data;
    return { json: { user_id: userId, event_id: eventId, reviewable: true, module: "profile" } };
  }
  if (path.endsWith("/sharing") || path.endsWith("/sharing/actions")) {
    if (method === "POST") {
      assert.equal(body.action, "copied");
      assert.equal(body.published_at, state.data.posted.published_at);
      state.answer.copied = true;
    }
    return { json: state.answer };
  }
  if (path === "/me/contact-qrs") return { json: { wechat: false, social: false } };
  if (path === "/me/onboarding") return { json: { profile: null, updated_at: null } };
  const json = state.api.member["/api" + path];
  if (method === "GET" && json !== undefined) return { json };
}

function respond(state, call) {
  const { role, path, request, method } = call;
  const { data, api } = state;
  if (path.includes("/media/") || path.startsWith("/avatars/")) return pictureResponse(state, path);
  if (api.pagePath === "/api" + path) {
    assert(state.published);
    const signed = request.headers().cookie?.includes("sample-active");
    if (role === "visitor") assert(!signed);
    if (!signed) state.publicReads++;
    return { json: signed ? data.ownerPage : data.publicPage };
  }
  if (role === "visitor") throw Error("未登录访问者不应请求 " + path);
  if (path.startsWith("/me/profile/")) return profile(state, call);
  if (path.includes("materials") || path.startsWith("/samples/uploads/"))
    return materialResponse(state, call);
  if (method === "POST" && path === "/account/consents") return { json: { consents: [] } };
  return account(state, call);
}

export async function prepareManual(browser, data) {
  const state = await stage([0, 2]);
  assert.equal(state.event.home.event_id, data.eventId);
  const samples = await uploadSamples(browser, data);
  const account = state.api.member["/api/me"];
  Object.assign(account, {
    id: data.userId,
    handle: data.person.handle,
    display_name: data.person.displayName,
  });
  state.api.member["/api/account/me"] = { ...account, status: "active" };
  return Object.assign(state, samples, {
    recordedAI: true,
    data,
    account,
    draft: data.before,
    first: data.first,
    publicReads: 0,
    selections: 0,
    confirmations: 0,
    round: 0,
    answer: { willingness: "unknown", copied: false, shared: false, saved: false },
    respond: (call) => respond(state, call),
  });
}
