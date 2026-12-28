import assert from "node:assert/strict";
import { readFile, realpath } from "node:fs/promises";
import { join, relative, sep, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { eventId } from "../fixtures.mjs";
import { recordedProfile } from "./backend.mjs";
import { makeMedia } from "./media.mjs";
import { accountFor } from "./profiles.mjs";
import { site } from "./scenes/stage.mjs";

const owner = accountFor("rich", false);

async function fromDisk(folder, name) {
  const file = await realpath(join(folder, name + ".json"));
  const relativePath = relative(folder, file);
  assert(!isAbsolute(relativePath) && !relativePath.startsWith(".." + sep));
  return JSON.parse(await readFile(file, "utf8"));
}

// 同一段文字可出现在不同账号中，快照覆盖原始字段之前必须各自核对归属。
export function mergeEvidence(original, snapshot) {
  for (const record of [original, snapshot]) {
    for (const key of ["userId", "user_id", "owner_id"]) {
      if (Object.hasOwn(record, key)) assert.equal(record[key], owner.id);
    }
    for (const key of ["eventId", "event_id"]) {
      if (Object.hasOwn(record, key)) assert.equal(record[key], eventId);
    }
    if (Object.hasOwn(record, "person")) {
      assert.equal(record.person.id, owner.id);
      assert.equal(record.person.handle, owner.handle);
      assert.equal(record.person.displayName, owner.display_name);
    }
    for (const key of [
      "initial",
      "draft",
      "checked",
      "final",
      "posted",
      "ownerPage",
      "publicPage",
    ]) {
      if (Object.hasOwn(record, key)) recordedProfile(owner, record[key]);
    }
  }
  return { ...original, ...snapshot };
}

// 在录屏前核对三个原始答复、工具和最终草稿。没有本次真实返回就直接停止。
async function interview(folder, evidence) {
  const turns = [];
  for (const [index, snapshot] of evidence.snapshots.entries()) {
    const turn = await fromDisk(folder, "interview-a-" + index);
    const file = "profile-a-t" + index + "-r" + turn.steps.length;
    const { reply } = await fromDisk(folder, file);
    assert.equal(reply.model, "deepseek-flash");
    assert(reply.usage?.prompt_tokens > 0 && reply.usage.completion_tokens > 0);
    assert.equal(reply.choices[0].message.content, snapshot.reply);
    assert.equal(turn.reply, snapshot.reply);
    assert.deepEqual(
      snapshot.draft.profile.facts.map((row) => row.text).sort(),
      turn.draft.profile.facts.map((row) => row.text).sort(),
    );
    turns.push(mergeEvidence(turn, snapshot));
  }
  assert.equal(turns.length, 3);
  return turns;
}

export async function evidenceFor(source) {
  const folder = await realpath(source);
  const root = fileURLToPath(new URL("../../../../../", import.meta.url));
  const where = relative(root, folder);
  assert(isAbsolute(where) || where.startsWith(".." + sep), "请选择仓库外的验证记录");
  const start = await fromDisk(folder, "interview-a-start");
  const data = await fromDisk(folder, "portrait-movie");
  assert.equal(start.userId, owner.id);
  assert.equal(start.eventId, eventId);
  assert.equal(start.person.handle, "linhe");
  assert.equal(data.publicPage.viewer, "anyone");
  assert.equal(data.publicPage.profile.owner.handle, start.person.handle);
  assert.equal(data.checked.pending.length, 0);
  assert.equal(data.posted.public_page, true);
  assert(!JSON.stringify(data.publicPage).includes(start.doc.id));
  const combined = mergeEvidence(start, data);
  return { ...combined, turns: await interview(folder, data) };
}

function imageRecord(item, index, media) {
  const path = "/api/profiles/linhe/media/" + item.result.media_id;
  const buffer = media.get(path);
  assert(buffer?.length);
  const title = index === 0 ? "林禾的头像插图.png" : "沿河口袋地图.png";
  return { kind: "photo", id: item.payload.material_id, buffer, title, mimeType: "image/png" };
}

export async function uploadSamples(browser, data) {
  const media = await makeMedia(browser);
  const { id, title, text } = data.doc;
  const doc = { id, title, kind: "file", mimeType: "text/plain", buffer: Buffer.from(text) };
  const pictures = data.chosen.map((item, index) => imageRecord(item, index, media));
  return { files: [doc, ...pictures], uploaded: [], media };
}

function newUpload(state, body) {
  const next = state.files[state.uploaded.length];
  assert.equal(body.kind, next.kind);
  assert.equal(body.mime, next.mimeType);
  assert.equal(body.size_bytes, next.buffer.length);
  assert.equal(body.title, next.title);
  const target = "/api/samples/uploads/" + next.id;
  const upload = { url: site + target, fields: { key: next.id } };
  return { json: { material: { id: next.id }, upload } };
}

function accept(state, path, request) {
  const next = state.files[state.uploaded.length];
  assert.equal(path, "/samples/uploads/" + next.id);
  assert(request.postDataBuffer()?.includes(next.buffer), "上传资料内容与虚构样例不一致");
  state.received = next.id;
  return { status: 204 };
}

export function materialResponse(state, { path, method, request, body }) {
  if (path === "/materials/uploads" && method === "POST") return newUpload(state, body);
  if (path.startsWith("/samples/uploads/")) return accept(state, path, request);
  if (path.startsWith("/materials/") && path.endsWith("/complete") && method === "POST") {
    const { id, kind, title } = state.files[state.uploaded.length];
    assert.equal(state.received, id);
    assert.equal(path, "/materials/" + id + "/complete");
    state.uploaded.push({ id, kind, title, status: "ready" });
    return { json: { id } };
  }
  if (path === "/materials" && method === "GET") return { json: { items: state.uploaded } };
}

export function pictureResponse(state, path) {
  const src = ("/api" + path).replace("/me/profile/media/", "/profiles/linhe/media/");
  const body = state.media.get(src);
  if (body) return { contentType: "image/png", body };
}

const event = (type, data) => "event: " + type + "\ndata: " + JSON.stringify(data) + "\n\n";

export function modelResponse(state, body) {
  const turn = state.data.turns[state.round];
  assert(turn, "未登记的访谈轮次");
  assert.equal(body.event_id, state.data.eventId);
  assert.equal(body.module, "profile");
  assert.equal(body.text, turn.text);
  assert.equal(state.first.next, "interview");
  state.draft = turn.draft;
  const message_id = "profile-" + ++state.round;
  const refresh = event("tool.finished", {
    call_id: message_id,
    tool: "profile.propose",
    ok: true,
  });
  const actions = turn.actions.map((item) => event("ui.directive", item)).join("");
  const reply = event("message.delta", { message_id, delta: turn.reply });
  return {
    contentType: "text/event-stream",
    body: refresh + actions + reply + event("message.done", {}),
  };
}
