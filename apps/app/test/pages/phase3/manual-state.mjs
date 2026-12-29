// 只对照仓库外的真实画像服务快照。虚构文件库、审核和发布账号均留在本机。
import assert from "node:assert/strict";
import { fixtureCookie, recordedProfile } from "./backend.mjs";
import { site, stage } from "./scenes/stage.mjs";
import {
  modelResponse,
  pictureResponse,
  materialResponse,
  uploadSamples,
} from "./manual-evidence.mjs";

function firstStep({ uploaded, draft, first }, { method }) {
  assert.equal(method, "GET");
  const materials = uploaded.filter((item) => item.kind === "file");
  return { json: { ...first, materials, draft_version: draft.draft_version } };
}

function savePhoto(state, body) {
  assert.equal(state.round, state.data.turns.length);
  const choice = state.data.chosen[state.selections];
  assert.equal(body.material_id, state.uploaded.at(-1).id);
  assert.deepEqual(body, choice.payload);
  state.draft = recordedProfile(state.account, choice.draft);
  state.selections++;
  return { json: choice.result };
}

function confirm(state, body) {
  const { confirmations, firstNow } = state.data;
  const row = confirmations[state.confirmations++];
  assert.deepEqual(body, { facts: [row.id] });
  state.draft = recordedProfile(state.account, row.draft);
  if (!row.draft.pending.length) state.first = firstNow;
  return { json: state.draft };
}

function publish(state, body) {
  const { data, api } = state;
  assert.equal(body.owner_id, state.account.id);
  recordedProfile(state.account, data.checked);
  const final = recordedProfile(state.account, data.final);
  const posted = recordedProfile(state.account, data.posted);
  assert.equal(body.draft_version, data.checked.draft_version);
  assert.equal(body.public_page, true);
  assert.equal(state.draft.pending.length, 0);
  assert.equal(state.confirmations, data.confirmations.length);
  assert(!state.published);
  state.published = true;
  state.draft = final;
  state.first = data.finalStep;
  api.guest[api.pagePath] = data.publicPage;
  api.member[api.pagePath] = data.ownerPage;
  state.account.profile_published_at = data.posted.published_at;
  state.account.has_avatar = true;
  state.account.public_page = true;
  state.account.share_path = "/p/" + data.person.handle;
  api.member["/api/events/" + data.eventId + "/home"] = state.events[2].home;
  return { json: { ...posted, ...final } };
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
  if (path.endsWith("/draft")) return { json: recordedProfile(state.account, state.draft) };
  if (method === "POST" && path.endsWith("/photos")) return savePhoto(state, body);
  if (method === "POST" && path.endsWith("/facts/confirm")) return confirm(state, body);
  if (method === "POST" && path.endsWith("/publish")) return publish(state, body);
}

function account(state, { path, method, body }) {
  if (method === "GET" && path === "/match/events/" + state.data.eventId + "/needs")
    return { json: { default_visibility: "members", writable: true, items: [] } };
  if (method === "GET" && path === "/events/" + state.data.eventId + "/roster/form/mine/reusable")
    return { json: { user_id: state.data.userId, current: {}, previous: {} } };
  if (path.endsWith("/turns")) {
    const response = modelResponse(state, body);
    state.draft = recordedProfile(state.account, state.draft);
    return response;
  }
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
  if (path === "/me/onboarding") return { json: { profile: null, updated_at: null } };
  const json = state.api.member["/api" + path];
  if (method === "GET" && json !== undefined) return { json };
}

// 只核对独立示例窗口中的虚构身份，绝不在断言或记录中附上请求头。
async function signedSample(request) {
  assert(new URL(request.url()).origin === site);
  const cookie = await request.headerValue("cookie");
  if (!cookie) return false;
  assert(cookie === fixtureCookie.name + "=" + fixtureCookie.value, "示例窗口出现其他身份");
  return true;
}

async function respond(state, call) {
  const { role, path, request, method } = call;
  const { data, api } = state;
  if (path.includes("/media/") || path.startsWith("/avatars/")) return pictureResponse(state, path);
  if (api.pagePath === "/api" + path) {
    assert(state.published);
    const signed = await signedSample(request);
    if (role === "visitor") assert(!signed);
    if (!signed) state.publicReads++;
    return { json: signed ? data.ownerPage : data.publicPage };
  }
  if (role === "visitor") {
    assert.equal(method, "GET");
    assert.equal("/api" + path, api.contactPath);
    assert(state.published && !(await signedSample(request)));
    return {
      json: { state: "guest", pub_no: data.publicPage.profile.meta.publishedNo, items: [] },
    };
  }
  if (path.startsWith("/me/profile/")) return profile(state, call);
  if (path.includes("materials") || path.startsWith("/samples/uploads/"))
    return materialResponse(state, call);
  if (method === "POST" && path === "/account/consents") return { json: { consents: [] } };
  return account(state, call);
}

export async function prepareManual(browser, data) {
  const state = await stage([0, 2]);
  assert.equal(state.event.home.event_id, data.eventId);
  const account = state.api.member["/api/me"];
  assert.equal(data.userId, account.id);
  assert.equal(data.person.id, account.id);
  assert.equal(data.person.handle, account.handle);
  assert.equal(data.person.displayName, account.display_name);
  assert.equal(state.api.member["/api/account/consents"].owner_id, account.id);
  const initial = recordedProfile(account, data.initial);
  const samples = await uploadSamples(browser, data);
  // 上次实访前，文件和两项文字已保存在这份快照。新建、选资料和逐题手填另由 checklist-all 验证。
  const { id, kind, title } = samples.files[0];
  samples.uploaded.push({ id, kind, title, status: "ready" });
  return Object.assign(state, samples, {
    recordedAI: true,
    data,
    account,
    draft: initial,
    first: data.filled,
    publicReads: 0,
    selections: 0,
    confirmations: 0,
    round: 0,
    answer: { willingness: "unknown", copied: false, shared: false, saved: false },
    respond: (call) => respond(state, call),
  });
}
