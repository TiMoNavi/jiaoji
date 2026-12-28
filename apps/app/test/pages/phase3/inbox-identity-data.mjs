import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PersonDetail } from "@jiaoji/schema";
import { fixtureFor, origin } from "./backend.mjs";
import { eventFor } from "./events.mjs";
import { inbox, peerRows } from "./inbox-access.mjs";

export const accountPath = "/api/account/me";
export const logoutPath = "/api/auth/logout";

// 在浏览器里核对原来那份文档。空白页和重载后的新文档都不能作为清除旧内容的证据。
export function clearedInbox({ doc, values }) {
  return (
    doc === document &&
    !!doc.querySelector(".mail-title") &&
    !doc.querySelector(".mail-card,.mail-note,.mail-channels,.jj-friend-channels") &&
    !values.some((value) => doc.body.textContent.includes(value))
  );
}

function accepted(pending, sender) {
  const row = {
    ...pending,
    id: randomUUID(),
    status: "accepted",
    requesterId: randomUUID(),
    requesterName: sender + "的搭档",
    message: sender + "介绍我来对照一下步骤图。",
  };
  const value = randomUUID().slice(0, 12) + "@example.invalid";
  const friend = {
    grant_id: row.id,
    user_id: row.requesterId,
    name: row.requesterName,
    channels: [{ kind: "email", label: "邮箱", value }],
  };
  return { row, friend, value };
}

function sample(event, kind, title, sender, message) {
  const { member } = fixtureFor(event, kind);
  const name = member[accountPath].display_name;
  const joined = member["/api/events"].joined[0];
  joined.title = title;
  const pending = {
    event_id: joined.id,
    status: "pending",
    supplemented: false,
    createdAt: event.home.as_of,
    avatar_url: null,
  };
  const requesterId = randomUUID();
  const received = { ...pending, id: randomUUID(), requesterId, requesterName: sender, message };
  const sent = {
    ...pending,
    id: randomUUID(),
    targetId: randomUUID(),
    targetName: "竹青",
    message: "要一起画个草图吗？",
  };
  const { row, friend, value } = accepted(pending, sender);
  member[inbox] = { incoming: [received, row], outgoing: [sent], contacts: [friend] };
  member["/api/match/people/" + requesterId] = PersonDetail.parse({
    brief: { id: requesterId, name: sender },
    facts: [],
  });
  member["/api/me/contact-qrs"] = { wechat: false, social: false };
  return {
    member,
    labels: { name, title, sender, message, accepted: row.message, channel: value },
  };
}

export async function identityScene() {
  const event = await eventFor(2);
  const first = sample(event, "simple", "纸桥试搭小组", "青山", "一起试试折桥面的方法吗？");
  const second = sample(event, "plain", "河岸导览小组", "方竹", "还想一起看看河边的岔路。");
  assert(first.member[accountPath].id !== second.member[accountPath].id);
  return { first, second, current: first, eventId: event.home.event_id, logouts: [], errors: [] };
}

function failure(status, code) {
  return { status, json: { error: { code, message: "本机走查暂时无法完成请求" } } };
}

function signOut(scene) {
  // 代理可能返回 200 和一段正文。只有 204 可以让另一个页面清掉登录状态。
  const status = [503, 200, 204][scene.logouts.length];
  assert(status && scene.current);
  scene.logouts.push(status);
  if (status === 503) return failure(status, "unavailable");
  if (status === 200) return { status, json: { confirmed: false } };
  scene.current = null;
  return { status };
}

export function respond(scene, role, method, url) {
  const { pathname: path, searchParams: params } = url;
  if (path === logoutPath) {
    assert(role === "settings" && method === "POST");
    return signOut(scene);
  }
  assert.equal(method, "GET");
  if (!scene.current) return failure(401, "unauthorized");
  const { member } = scene.current;
  if (path === inbox && params.size) {
    assert(params.size === 1 && params.has("peer_id"));
    return { json: peerRows(member[inbox], params.get("peer_id")) };
  }
  if (path.startsWith("/api/match/people/")) {
    const [row] = member[inbox].incoming;
    assert(params.size === 2 && path === "/api/match/people/" + row.requesterId);
    assert(params.get("event_id") === row.event_id && params.get("grant_id") === row.id);
  }
  assert(Object.hasOwn(member, path), "未登记的页面读取");
  return { json: member[path] };
}

export async function routeScene(page, scene, role) {
  await page.route(origin + "/api/**", async (route) => {
    const request = route.request();
    let result;
    try {
      result = respond(scene, role, request.method(), new URL(request.url()));
    } catch {
      scene.errors.push("账号走查出现未登记的接口或写入");
      return route.abort();
    }
    return route.fulfill({ ...result, headers: { "cache-control": "no-store" } });
  });
  // 只测退出后的落点，登录和首页在本机截断，不进入任何登录服务。
  const end = (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: "<!doctype html><html lang='zh-CN'><body><main>已返回</main></body></html>",
    });
  await page.route(origin + "/", end);
  await page.route(origin + "/login**", end);
}
