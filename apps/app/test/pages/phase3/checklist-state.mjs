// 手填样例只驱动浏览器。草稿与上一版分开保存，读者范围沿用产品的权限判断。
import assert from "node:assert/strict";
import {
  DraftProfileData,
  ProfileData,
  ProfileFirstStep,
  SaveProfileFirstStep,
} from "@jiaoji/schema";
import { profileForReader } from "../../../../../packages/policy/src/index.ts";
import { fixtureFor } from "./backend.mjs";
import { eventFor } from "./events.mjs";

export const manual = {
  link: "https://shiori.example/bridge",
  first: "用一张纸折出能承重的小桥",
  revision: "画折纸步骤图，让第一次试折的人也能搭出一座桥",
  previous: "周末沿着河岸散步",
  updated: "边走边画沿河路线，把岔路做成口袋地图",
  note: "我通常先独自试走，再和朋友对照路线。",
  invitation: "我可以陪大家一起试走，标出容易迷路的转弯处。",
  photo: "第一次沿河试走",
  replacement: "沿河口袋地图的第二版",
};
export const key = (i) => "00000000-0000-4000-8000-" + String(i).padStart(12, "0");
export const interestId = "f_MAPRVERA";
export const galleryId = "f_MAPRVERD";

function interest(text, status = "confirmed") {
  return {
    id: interestId,
    block: "interests",
    role: "interest",
    text,
    data: { title: text },
    status,
    source: { kind: "user_edit" },
  };
}
function returning() {
  const source = { kind: "user_edit" };
  const status = "confirmed";
  return [
    interest(manual.previous),
    {
      id: "f_MAPRVERB",
      block: "about",
      role: "identity",
      text: manual.note,
      data: { kind: "bio", text: manual.note },
      audience: "owner",
      aiUse: ["build"],
      status,
      source,
    },
    {
      id: "f_MAPRVERC",
      block: "offers",
      role: "offer",
      text: manual.invitation,
      data: { title: manual.invitation },
      audience: "event",
      status,
      source,
    },
  ];
}

function documentFor(account, facts) {
  const ids = { interests: "b_RAVERA", about: "b_RAVERB", offers: "b_RAVERC", gallery: "b_RAVERD" };
  const blocks = facts.map(({ id, block }) => ({ type: block, id: ids[block], factIds: [id] }));
  return DraftProfileData.parse({
    schemaVersion: 2,
    owner: { handle: account.handle, displayName: account.display_name },
    layout: { template: "manual", blocks },
    facts,
    meta: { view: "owner" },
  });
}

export function refresh(state) {
  const { draft, account } = state;
  const { facts } = draft.profile;
  draft.profile = documentFor(account, facts);
  draft.profile.meta.draftVersion = ++draft.draft_version;
  draft.pending = facts
    .filter((f) => f.status === "draft")
    .map(({ id, block, text }) => ({ id, block, text }));
  const confirmed = facts.filter((f) => f.status === "confirmed");
  const done = confirmed.length;
  draft.checklist = { entries: [], done, total: 4, pending: draft.pending.length };
  draft.profile_progress = { done, total: 4 };
}

export function projection(profile, kind, eventId) {
  const viewer = kind === "event" ? { kind, eventId } : { kind };
  return ProfileData.parse(
    profileForReader(profile, viewer, { sharedEvent: kind === "event" }, true),
  );
}

export function freeze(state, publicPage) {
  const { draft, account } = state;
  const publishedNo = (draft.published_no ?? 1) + 1;
  const updatedAt = new Date(Date.parse(state.when) + publishedNo * 1000).toISOString();
  const snapshot = structuredClone(draft.profile);
  snapshot.meta = { view: "owner", publishedNo, updatedAt };
  state.previous = snapshot;
  draft.published_no = publishedNo;
  draft.profile.meta.publishedNo = publishedNo;
  account.profile_published_at = updatedAt;
  account.public_page = publicPage;
  account.share_path = publicPage ? "/p/" + account.handle : null;
  Object.assign(state.member["/api/account/me"], account);
  return {
    ...draft,
    public_page: publicPage,
    public_profile: publicPage ? projection(snapshot, "anyone") : null,
  };
}

export async function scenario(kind, media) {
  const published = kind === "return";
  const event = await eventFor(published ? 2 : 0, !published);
  const { member } = fixtureFor(event, published ? "rich" : "simple");
  const account = member["/api/me"];
  Object.assign(account, { avatar_version: null, has_avatar: false });
  member["/api/account/me"] = { ...account, status: "active" };
  member["/api/me/contact-qrs"] = { wechat: false, social: false };
  member["/api/me/onboarding"] = { profile: null, updated_at: null };
  const draft = member["/api/me/profile/draft"];
  draft.profile = documentFor(account, published ? returning() : []);
  draft.lens = published ? "hackathon" : "casual";
  draft.published_no = null;
  draft.draft_version = published ? 3 : 0;
  const state = {
    kind,
    member,
    account,
    draft,
    media,
    eventId: event.home.event_id,
    when: event.home.as_of,
    materialIds: published ? [] : null,
    links: [],
    edits: new Set(),
    photos: [],
    publications: [],
    calls: [],
    failures: [],
  };
  refresh(state);
  if (published) freeze(state, true);
  return state;
}

function proof(state, fact) {
  return {
    id: fact.id,
    origin: "user",
    source: fact.source,
    edited: state.edits.has(fact.id),
    confirmed: fact.status === "confirmed",
  };
}

export function firstStep(state) {
  const { draft, materialIds, links, account } = state;
  const rows = draft.profile.facts.filter((row) => row.block !== "gallery");
  const item = rows.find((row) => row.id === interestId);
  const hasDraft = item || materialIds !== null;
  return ProfileFirstStep.parse({
    next: item ? "interview" : hasDraft ? "quick_fill" : "materials",
    prompt: "核对本人填写的资料。",
    state: draft.published_no ? "published" : hasDraft ? "draft" : "empty",
    draft_version: draft.draft_version,
    display_name: account.display_name,
    offer: null,
    interest: item
      ? { id: item.id, text: item.text, confirmed: item.status === "confirmed" }
      : null,
    evidence: rows.map((row) => proof(state, row)),
    materials: links,
    material_ids: materialIds,
    materials_unavailable: false,
  });
}

export function saveFirst(state, body) {
  const input = SaveProfileFirstStep.parse(body);
  assert.equal(input.draft_version, state.draft.draft_version);
  assert(!Object.hasOwn(input, "offer"), "只填兴趣时不应添加供给");
  if (input.material_ids) {
    for (const id of input.material_ids)
      assert(state.links.some((row) => row.id === id && row.status === "ready"));
    state.materialIds = input.material_ids;
  }
  if (input.interest) {
    assert.equal(input.interest, manual.first);
    assert.equal(input.display_name, state.account.display_name);
    assert.deepEqual(input.material_ids, []);
    state.draft.profile.facts = [interest(input.interest, "draft")];
  }
  refresh(state);
  return firstStep(state);
}

export function edit(state, body) {
  const item = state.draft.profile.facts.find((row) => row.id === interestId);
  assert(item);
  const text = state.kind === "return" ? manual.updated : manual.revision;
  assert.deepEqual(body, {
    text,
    data: { title: text },
    audience: state.kind === "return" ? "public" : "event",
    aiUse: ["build"],
  });
  Object.assign(item, body, { status: "confirmed", rev: item.rev + 1 });
  state.edits.add(item.id);
  refresh(state);
  return state.draft;
}
