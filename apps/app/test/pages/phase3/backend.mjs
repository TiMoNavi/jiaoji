import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { MyEvents, Uuid } from "@jiaoji/schema";
import { profileSession } from "../fixtures.mjs";
import { accountFor, profileFor } from "./profiles.mjs";
import { makeMedia } from "./media.mjs";

function port(value) {
  const number = Number(value);
  assert(Number.isInteger(number) && number > 0 && number <= 65535);
  return number;
}

const appPort = port(process.env.PAGE_TEST_PORT ?? 14772);
const apiPort = port(process.env.PAGE_TEST_API_PORT ?? 14771);
assert.notEqual(appPort, apiPort);
export const localOrigin = "http://127.0.0.1:" + appPort;
export const origin =
  process.env.PAGE_TEST_EXAMPLE === "1" ? "https://event.jiaoji.test" : localOrigin;
export const fixtureCookie = { name: "jiaoji_session", value: "sample-active", url: origin };

function joined({ member, home }) {
  const { title, starts_at, ends_at, location } = member.info;
  const row = {
    id: home.event_id,
    code: member.code,
    title,
    starts_at,
    ends_at,
    location,
    status: "published",
    role: "member",
    state: "active",
    member_count: home.template_id === "casual" ? 18 : 86,
  };
  return MyEvents.parse({ organized: [], joined: [row] });
}

// 旧回放可能没有 owner_id。用已核实的原账号和画像逐份比对，拒绝替换已有的属主。
export function recordedProfile(account, record) {
  assert(Uuid.safeParse(account.id).success && account.handle && account.display_name);
  for (const field of ["owner_id", "user_id"]) {
    if (Object.hasOwn(record, field)) assert.equal(record[field], account.id);
  }
  const profiles = [record.profile, record.public_profile].filter(Boolean);
  assert(profiles.length > 0);
  for (const { owner } of profiles) {
    assert.equal(owner.handle, account.handle);
    assert.equal(owner.displayName, account.display_name);
  }
  return { ...record, owner_id: account.id };
}

function personal(kind, stage, event) {
  const published = stage === "published";
  const account = accountFor(kind, published);
  const data = profileSession(account);
  const sample = data["/me/profile/draft"];
  const draft = stage === "empty" ? structuredClone(sample.profile) : profileFor(kind, "owner");
  draft.owner = { displayName: account.display_name, handle: account.handle };
  draft.meta = { draftVersion: 3, updatedAt: event.home.as_of };
  const done = published ? 3 : stage === "draft" ? 1 : 0;
  return {
    "/api/account/me": { ...account, status: "active" },
    "/api/account/consents": data["/account/consents"],
    "/api/me": account,
    "/api/me/contact-qrs/settings": data["/me/contact-qrs/settings"],
    "/api/me/contacts": data["/me/contacts"],
    "/api/me/profile/draft": {
      ...sample,
      event: { id: event.home.event_id, title: event.member.info.title },
      profile: draft,
      draft_version: 3,
      published_no: published ? 2 : null,
      checklist: { ...sample.checklist, done, total: 3 },
    },
  };
}

export function fixtureFor(event, kind = "rich") {
  const stage = event.home.profile.state;
  const path = "/api/invites/" + event.member.code;
  const profile = profileFor(kind);
  const base = "/api/profiles/" + profile.owner.handle;
  const pagePath = base + "/page";
  const contactPath = base + "/contacts";
  const guest = { [path]: event.visitor };
  const member = {
    ...personal(kind, stage, event),
    [path]: event.member,
    ["/api/events/" + event.home.event_id + "/home"]: event.home,
    "/api/events": joined(event),
    "/api/contacts/inbox": { incoming: [], outgoing: [], contacts: [] },
  };
  if (stage === "published") {
    guest[pagePath] = { profile, viewer: "anyone" };
    guest[contactPath] = { state: "guest", pub_no: profile.meta.publishedNo, items: [] };
    member[pagePath] = { profile: profileFor(kind, "owner"), viewer: "owner" };
  }
  return { event, kind, guest, member, pagePath, contactPath, profile, requests: [] };
}

function respond(test, request, response, media) {
  const path = new URL(request.url, origin).pathname;
  const cookie = fixtureCookie.name + "=" + fixtureCookie.value;
  const signed = request.headers.cookie?.split(/;\s*/).includes(cookie) ?? false;
  const picture = test?.kind === "rich" && test.guest[test.pagePath] && media.get(path);
  const data = signed ? test?.member : test?.guest;
  const known =
    request.method === "GET" && (Boolean(picture) || (data && Object.hasOwn(data, path)));
  const status = known ? 200 : 404;
  test?.requests.push({ path, signed, status });
  response.writeHead(status, {
    "Cache-Control": "private, no-store",
    "Content-Type": known && picture ? "image/png" : "application/json",
  });
  if (!known)
    return response.end(JSON.stringify({ error: { code: "not_found", message: "暂无此内容" } }));
  response.end(picture || JSON.stringify(data[path]));
}

export async function openFixtures(browser) {
  const media = await makeMedia(browser);
  let active;
  const server = createServer((req, res) => respond(active, req, res, media));
  server.listen(apiPort, "127.0.0.1");
  await once(server, "listening");
  return {
    use(test) {
      active = test;
    },
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}
