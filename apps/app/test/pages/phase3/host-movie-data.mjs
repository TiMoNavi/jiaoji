import assert from "node:assert/strict";
import { readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  EventEdit,
  EventSuggestion,
  MyEvents,
  OwnedEvent,
  PublicEvent,
  RosterLookup,
  missingForPublish,
} from "@jiaoji/schema";
import { consentSample, eventId, invite } from "../fixtures.mjs";
import { emptyRoster, reserve, publish } from "../creation-receipt.mjs";
import { addTasks, hackathon, patchBoard, readSetup } from "./host-movie-activities.mjs";

const eventPath = "/events/" + eventId;
const activities = eventPath + "/activities";
const invitation = "/api/invites/" + invite.code;

export async function readDraft(filename) {
  assert(filename && filename.endsWith(".json"), "请指定仓库外真实起草结果的 JSON 文件。");
  const root = fileURLToPath(new URL("../../../../../", import.meta.url));
  const file = await realpath(filename).catch(() => null);
  assert(file, "未找到本次 DeepSeek 起草结果，已停止录制。");
  const path = relative(await realpath(root), file);
  assert(isAbsolute(path) || path.startsWith(".." + sep), "请使用仓库外的建场草稿。");
  const source = await stat(file);
  assert(source.isFile() && source.size > 0 && source.size < 65536);
  const data = await readFile(file, "utf8")
    .then((text) => JSON.parse(text.replace(/^\uFEFF/, "")))
    .catch(() => null);
  const idea = data?.idea;
  assert(
    typeof idea === "string" && idea === idea.trim() && idea.length >= 2 && idea.length <= 500,
    "建场原话不完整",
  );
  const draft = EventSuggestion.safeParse(data.result);
  assert(draft.success && draft.data.kind === "hackathon", "请选择已通过校验的黑客松草稿");
  assert(draft.data.title && draft.data.description, "建议缺少活动标题或介绍");
  return { idea, result: draft.data };
}

function create(state, body) {
  assert(state.proposed && !state.owned, "必须先取得本次起草结果，只能创建一场");
  state.creation = body;
  state.owned = reserve(body, state.accounts.host.id);
  const { info, template_id, join_policy } = state.owned;
  const expected = state.draft.result;
  for (const field of ["title", "description"]) {
    assert.equal(info[field], expected.fill?.[field] ?? expected[field]);
  }
  assert.deepEqual(
    [template_id, join_policy, info.competition_entry],
    ["hackathon", "approval", "team"],
  );
  const facts = state.event.home.poster;
  for (const field of ["starts_at", "ends_at"])
    assert.equal(Date.parse(info[field]), Date.parse(facts[field]));
  assert.deepEqual([info.location, info.capacity, info.fee], [facts.location, 120, ""]);
  assert.deepEqual(missingForPublish(info), []);
  state.boards = hackathon();
  assert.equal(readSetup(state.boards).issues.length, 2);
  return { status: 201, json: state.owned };
}

export function additions(result) {
  const { subtitle, keywords, audience } = result;
  return Object.entries({ subtitle, keywords, audience, fee: "免费" }).filter(
    ([, value]) => value?.length,
  );
}

function edit(state, body) {
  const [key] = Object.keys(body);
  const expected = new Map(additions(state.draft.result));
  assert(expected.has(key) && !state.edited.has(key));
  const change = EventEdit.parse(body);
  assert.deepEqual(change, { [key]: expected.get(key) });
  const { audience, ...details } = change;
  const info = { ...state.owned.info, ...details };
  state.owned = OwnedEvent.parse({
    ...state.owned,
    info,
    audience: audience ?? state.owned.audience,
  });
  state.edited.add(key);
  return published(state);
}

function published(state) {
  const publicEvent = PublicEvent.parse({ ...invite, ...state.owned, viewer: null });
  state.api.guest[invitation] = publicEvent;
  state.api.member[invitation] = PublicEvent.parse({ ...publicEvent, viewer: invite.viewer });
  return { json: state.owned };
}

function submit(state, { path, body, method, role }) {
  assert.equal(role, "host");
  if (method === "POST" && path === "/events/ai-draft") {
    assert(!state.proposed && !state.owned);
    assert(body?.idea === state.draft.idea, "输入内容与已核准的起草请求不一致");
    state.proposed = true;
    // 只重放指定文件里的同一次真实答复。任何请求都不转发给模型。
    return { json: state.draft.result };
  }
  if (method === "POST" && path === "/events") return create(state, body);
  if (method === "POST" && path === eventPath + "/publish") {
    state.owned = publish(state.owned, body, state.creation);
    return published(state);
  }
  assert.equal(state.owned?.status, "published", "发布成功后才能配置板块和资料");
  if (method === "PATCH" && path === eventPath) return edit(state, body);
  if (method === "POST" && path === activities)
    return { status: 201, json: addTasks(state.boards, body) };
  if (method === "PATCH" && path.startsWith(activities + "/")) {
    const id = path.slice(activities.length + 1);
    return { json: patchBoard(state.boards, id, body) };
  }
  assert.fail("未登记的主办方操作");
}

function sessionData(state, role, path) {
  const account = state.accounts[role];
  assert(account);
  if (path === "/me" || path === "/account/me") return account;
  if (path === "/account/consents") return consentSample(account);
  if (path === "/contacts/inbox") return { incoming: [], outgoing: [], contacts: [] };
  if (path === "/me/profile/draft")
    return { owner_id: account.id, checklist: { done: 0, total: 3 } };
  if (path === "/events") {
    const event = state.owned;
    const row = event && { ...event, ...event.info, role: "organizer", state: "active" };
    return MyEvents.parse({ organized: role === "host" && row ? [row] : [], joined: [] });
  }
}

function managerData(state, path) {
  if (path === eventPath) return state.owned;
  if (path === eventPath + "/roster") return emptyRoster();
  if (path === eventPath + "/setup") return readSetup(state.boards);
  if (path === eventPath + "/members") return { items: [] };
  if (path === activities)
    return { items: state.boards, role: "organizer", participant: false, onsite: true };
  if (path === "/reports/events/" + eventId) {
    return {
      sections: [{ title: "报名", metrics: [{ label: "已入场", value: "0" }] }],
      tables: ["报名表"],
    };
  }
}

function inviteData(state, { path, url }) {
  assert.equal(state.owned?.status, "published");
  if (path === "/roster/lookup") {
    assert.equal(url.searchParams.get("code"), state.owned.code);
    return RosterLookup.parse({
      event_id: eventId,
      title: state.owned.info.title,
      methods: [],
      admits: true,
    });
  }
  if (path === eventPath + "/roster/form/mine") return { enabled: false, complete: true };
  if (path === "/invites/" + invite.code + "/people") {
    return { visibility: state.owned.people_visibility, visible: false, items: [], total: 0 };
  }
}

function respond(state, call) {
  const { path, method, role } = call;
  if (method !== "GET") return submit(state, call);
  const json =
    sessionData(state, role, path) ??
    (role === "host" ? managerData(state, path) : inviteData(state, call));
  if (json !== undefined) return { json };
  if (path.startsWith("/invites/")) assert.equal(state.owned?.status, "published");
}

export function attachHost(state, draft, accounts) {
  delete state.api.guest[invitation];
  delete state.api.member[invitation];
  state.accounts = accounts;
  state.draft = draft;
  state.boards = [];
  state.edited = new Set();
  state.activities = () => state.boards;
  state.respond = (call) => respond(state, call);
  return state;
}
