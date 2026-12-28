import assert from "node:assert/strict";
import { CreateEventNeed, EventNeed, ProfilePreviewQuery, Uuid } from "@jiaoji/schema";
import { origin } from "./backend.mjs";
import { profileFor } from "./profiles.mjs";
import {
  edit,
  firstStep,
  freeze,
  galleryId,
  interestId,
  key,
  manual,
  projection,
  refresh,
  saveFirst,
} from "./checklist-state.mjs";

const photoName = "河岸散步插画.png";
const mapItem = { kind: "photo", id: key(13), title: "折页路线图.png", status: "ready" };
const scanning = { kind: "photo", id: key(14), title: "尚未处理的插图.png", status: "parsing" };
export const replacementId = mapItem.id;
const picturePath = "/api/me/profile/media/";

export function fileFor(state) {
  const buffer = state.media.get(profileFor("rich").owner.avatar.src);
  assert(buffer.length > 0);
  return { buffer, name: photoName, mimeType: "image/png" };
}

function materials(state) {
  const available = state.kind === "return" ? [mapItem, scanning, ...(state.uploaded ?? [])] : [];
  return { json: { items: [...available, ...state.links] } };
}

function addLink(state, body) {
  assert.deepEqual(body, { url: manual.link });
  const ready = state.links.length === 1;
  const item = {
    id: key(40 + state.links.length),
    kind: "link",
    title: body.url,
    status: ready ? "ready" : "failed",
  };
  state.links.push(item);
  return { json: item };
}

function upload(state, { path, body, request }) {
  const { buffer } = fileFor(state);
  state.uploaded ??= [];
  const id = key(11 + state.uploaded.length);
  const target = "/api/checklist-uploads/" + id;
  if (path === "/api/materials/uploads") {
    assert.equal(body.title, photoName);
    assert.equal(body.kind, "photo");
    assert.equal(body.mime, "image/png");
    assert.equal(body.size_bytes, buffer.length);
    return { json: { material: { id }, upload: { url: origin + target, fields: { key: id } } } };
  }
  if (path === target) {
    assert(request.postDataBuffer()?.includes(buffer));
    state.received = id;
    return { status: 204 };
  }
  assert.equal(path, "/api/materials/" + id + "/complete");
  assert.equal(state.received, id);
  const current = { id, kind: "photo", title: photoName, status: "ready" };
  if (!state.uploaded.length)
    Object.assign(current, { status: "failed", error: "照片处理未完成，请重试。" });
  state.uploaded.push(current);
  return { json: { id } };
}

function savePhoto(state, body) {
  const old = state.photo;
  const caption = old ? manual.replacement : manual.photo;
  const material = old ? replacementId : key(12);
  assert.deepEqual(body, {
    material_id: material,
    purpose: "gallery",
    audience: "event",
    caption,
    ...(old ? { replace_id: old.id, fact_id: galleryId } : {}),
  });
  const id = key(old ? 22 : 21);
  const profile = profileFor("rich");
  const src = old
    ? profile.facts.find((f) => f.data.image).data.image.src
    : profile.owner.avatar.src;
  state.photo = { id, buffer: state.media.get(src) };
  const image = { mediaId: id, src: picturePath + id, alt: caption };
  const data = { image, caption };
  const row = {
    id: galleryId,
    block: "gallery",
    role: "interest",
    audience: "event",
    text: caption,
    source: { kind: "photo", materialId: material },
    data,
    status: "confirmed",
    aiUse: [],
  };
  const profileDraft = state.draft.profile;
  profileDraft.facts = [...profileDraft.facts.filter((f) => f.id !== galleryId), row];
  state.photos.push(old ? "replace" : "add");
  refresh(state);
  return { json: { media_id: id, fact_id: galleryId } };
}

function removePhoto(state, path) {
  assert.equal(path, "/api/me/profile/photos/" + state.photo.id);
  state.draft.profile.facts = state.draft.profile.facts.filter((row) => row.id !== galleryId);
  state.photos.push("remove");
  state.photo = null;
  refresh(state);
  return { status: 204 };
}

function preview(state, url) {
  const { view, version, event_id } = ProfilePreviewQuery.parse(
    Object.fromEntries(url.searchParams),
  );
  assert.equal(event_id, view === "event" ? state.eventId : undefined);
  const source = version === "draft" ? state.draft.profile : state.previous;
  const profile = projection(source, view, event_id);
  if (view === "anyone") {
    const serialized = JSON.stringify(profile);
    for (const text of [manual.invitation, manual.note, picturePath, galleryId])
      assert(!serialized.includes(text));
  }
  return { json: { profile, viewer: view, version } };
}

function publish(state, body) {
  assert.equal(body.owner_id, state.account.id);
  assert.equal(state.draft.owner_id, state.account.id);
  assert(Uuid.safeParse(body.request_id).success);
  assert.equal(body.draft_version, state.draft.draft_version);
  assert.equal(state.draft.pending.length, 0);
  const attempts = state.publications;
  attempts.push(body);
  if (attempts.length === 1) {
    assert(body.public_page);
    state.failures.push(503);
    return {
      status: 503,
      json: { error: { code: "internal", message: "这次没能发布，草稿还在，请稍后重试。" } },
    };
  }
  if (attempts.length === 2) assert.deepEqual(body, attempts[0], "同一版重试不应重复发布");
  else {
    assert.equal(attempts.length, 3);
    assert.equal(body.public_page, false);
    assert.notEqual(body.request_id, attempts[0].request_id);
  }
  return { json: freeze(state, body.public_page) };
}

function registration(state, body) {
  const { draft, account } = state;
  assert.equal(state.kind, "manual");
  assert.deepEqual(body, {
    user_id: account.id,
    draft_version: draft.draft_version,
    answers: { role: manual.role, skills: [manual.skills] },
  });
  assert(!draft.registration);
  draft.registration = { f_MAPRVERH: "role", f_MAPRVERJ: "skills" };
  for (const [id, key] of Object.entries(draft.registration)) {
    const text = manual[key];
    const label = key === "role" ? "身份" : "会什么";
    draft.profile.facts.push({
      id,
      block: "about",
      role: "identity",
      text,
      data: { kind: "info", label, value: text },
      status: "draft",
      source: { kind: "user_edit" },
      aiUse: ["match_rank", "match_cite"],
    });
  }
  refresh(state);
  return { json: draft };
}

function profile(state, { url, path, method, body }) {
  const action = path.slice("/api/me/profile/".length);
  if (action === "preview" && method === "GET") return preview(state, url);
  if (path.startsWith(picturePath) && method === "GET") {
    assert.equal(path, picturePath + state.photo.id);
    return { contentType: "image/png", body: state.photo.buffer };
  }
  assert.equal(url.search, "?event_id=" + state.eventId);
  if (action === "draft" && method === "GET") return { json: state.draft };
  if (action === "first-step" && method === "GET") return { json: firstStep(state) };
  if (action === "first-step" && method === "PUT") return { json: saveFirst(state, body) };
  if (action === "registration" && method === "PUT") return registration(state, body);
  if (action === "facts/confirm" && method === "POST") {
    assert.equal(state.kind, "manual");
    assert.deepEqual(body, { facts: state.draft.pending.map((row) => row.id) });
    for (const row of state.draft.profile.facts) row.status = "confirmed";
    refresh(state);
    return { json: state.draft };
  }
  if (action === "facts/" + interestId && method === "PATCH") return { json: edit(state, body) };
  if (action === "photos" && method === "POST") return savePhoto(state, body);
  if (action.startsWith("photos/") && method === "DELETE") return removePhoto(state, path);
  if (action === "publish" && method === "POST") return publish(state, body);
  throw Error("没有登记的画像请求 " + method + " " + action);
}

function createNeed(state, path, body) {
  const { text, visibility, category, expires_at } = CreateEventNeed.parse(body);
  assert.equal(state.kind, "manual");
  assert.equal(text, manual.need);
  assert.equal(visibility, "recommendation_only");
  assert.equal(state.member[path].items.length, 0);
  const item = EventNeed.parse({
    id: key(91),
    version: 1,
    status: "active",
    text,
    visibility,
    category,
    expires_at,
  });
  state.member[path].items.push(item);
  return { json: item };
}

function changeNeed(state, needs, { method, path, body }) {
  const keyPath = needs + "/" + key(91);
  assert.equal(state.kind, "again");
  const item = state.member[needs].items[0];
  if (method === "PATCH" && path === keyPath) {
    assert.deepEqual(body, {
      version: 1,
      text: manual.need,
      category: null,
      visibility: "members",
      expires_at: null,
    });
    Object.assign(item, { visibility: "members", version: 2 });
  } else {
    assert.equal(method, "POST");
    assert.equal(path, keyPath + "/stop");
    assert.deepEqual(body, { version: 2 });
    Object.assign(item, { status: "stopped", version: 3 });
  }
  return { json: EventNeed.parse(item) };
}

function answer(state, request) {
  const url = new URL(request.url());
  assert.equal(url.origin, origin);
  const method = request.method();
  const path = url.pathname;
  assert(!path.includes("/conversations/"), "手填截图不允许访谈请求");
  const json = request.headers()["content-type"]?.includes("application/json");
  const body = json && request.postData() ? request.postDataJSON() : undefined;
  const call = { url, path, request, method, body };
  state.calls.push({ method, path });
  if (path.startsWith("/api/me/profile/")) return profile(state, call);
  const needs = "/api/match/events/" + state.eventId + "/needs";
  if (method === "POST" && path === needs) return createNeed(state, path, body);
  if (path.startsWith(needs + "/")) return changeNeed(state, needs, call);
  if (path === "/api/materials" && method === "GET") return materials(state);
  if (path === "/api/materials/links" && method === "POST") return addLink(state, body);
  if (method === "POST" && /^\/api\/(materials|checklist-uploads)\//.test(path))
    return upload(state, call);
  if (method === "PATCH" && path === "/api/account/consents/match") {
    assert.deepEqual(body, { owner_id: state.account.id, granted: false });
    assert.equal(state.member["/api/account/consents"].owner_id, state.account.id);
    state.member["/api/account/consents"].consents = [{ purpose: "match", revokedAt: state.when }];
    return { status: 204 };
  }
  if (method === "GET" && Object.hasOwn(state.member, path)) return { json: state.member[path] };
  if (method === "GET" && path === "/api/match/events/" + state.eventId + "/sharing")
    return { json: { willingness: "unknown", saved: false, copied: false, shared: false } };
  throw Error("没有登记的请求 " + method + " " + path);
}

export async function intercept(page, state) {
  await page.route("**/api/**", async (route) => {
    try {
      await route.fulfill(answer(state, route.request()));
    } catch (error) {
      state.failure ??= error;
      await route.abort().catch(() => {});
    }
  });
}
