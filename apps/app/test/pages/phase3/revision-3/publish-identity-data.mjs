import assert from "node:assert/strict";
import { origin } from "../backend.mjs";
import { key, projection } from "../checklist-state.mjs";
import {
  consentPath,
  draftPath,
  publishPath,
  respond,
  routeSample,
  sample,
} from "./publish-fixture.mjs";

export const accountPath = "/api/account/me";
export const readerPath = "/api/me/profile/preview";
const settingsPath = "/api/account/consents";
const profilePath = "/api/me/profile/draft";
const otherWindow = origin + "/publish-sample-window";
const actions = new Map([
  [draftPath, "stories"],
  [consentPath, "consent"],
  [publishPath, "publish"],
]);

// 两份虚构草稿版号、经历编号、昵称都相同。只有当前登录人的编号可以证明归属。
function another(first) {
  const second = structuredClone(first);
  second.owner = key(712);
  Object.assign(second.account, { id: second.owner, handle: "pinepath" });
  Object.assign(second.member[accountPath], second.account);
  second.member[settingsPath].owner_id = second.owner;
  second.draft.owner_id = second.owner;
  second.draft.profile.owner.handle = second.account.handle;
  for (const row of second.draft.profile.facts) {
    if (row.block !== "projects") continue;
    row.text = "我在松林画过步道地图，随后又补充了岔路标记。";
    row.data = { title: "松林步道", description: row.text };
  }
  assert.notEqual(first.owner, second.owner);
  assert.equal(second.member[profilePath].draft_version, first.draft.draft_version);
  return second;
}

export async function identitySample() {
  const first = await sample();
  const second = another(first);
  return { first, second, current: first, actions: [], errors: [], navigations: 0 };
}

// 另一个同源标签没有产品脚本。通过它切换本次测试共用的登录人，或发出浏览器原生 storage 事件。
export async function openOther(context, scene) {
  const other = await context.newPage();
  await other.route("**/*", async (route) => {
    const request = route.request();
    if (request.url() === otherWindow && request.method() === "GET")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>本机样例</title>",
      });
    if (request.url() === otherWindow && request.method() === "POST") {
      scene.current = request.postData() === "switch" ? scene.second : null;
      return route.fulfill({ status: 204 });
    }
    if (scene.current && request.method() === "GET") {
      if (request.url() === origin + accountPath)
        return route.fulfill({ json: scene.current.member[accountPath] });
      if (request.url() === origin + profilePath)
        return route.fulfill({ json: scene.current.draft });
    }
    return route.abort();
  });
  await other.goto(otherWindow);
  return other;
}

export async function switchUser({ other, first, second }) {
  const switched = await other.evaluate(
    async ({ accountPath, profilePath, owner, version }) => {
      const change = await fetch(location.href, { method: "POST", body: "switch" });
      const account = await (await fetch(accountPath)).json();
      const draft = await (await fetch(profilePath)).json();
      return (
        change.status === 204 &&
        account.id === owner &&
        draft.owner_id === owner &&
        draft.draft_version === version
      );
    },
    { accountPath, profilePath, owner: second.owner, version: first.draft.draft_version },
  );
  assert(switched, "另一窗口的登录人与同版本草稿未就绪");
}

export async function logout({ other }) {
  const ok = await other.evaluate(async () => {
    const response = await fetch(location.href, { method: "POST", body: "logout" });
    if (response.status !== 204) return false;
    localStorage.setItem("jiaoji-account-logout", String(Date.now()));
    return true;
  });
  assert(ok);
}

function account(scene) {
  if (scene.failedCheck) {
    scene.actions.push("failed");
    return { status: 503, json: { error: { code: "unavailable", message: "暂时无法核对" } } };
  }
  assert(scene.current);
  scene.actions.push(scene.current === scene.first ? "owner" : "another");
  return { json: scene.current.member[accountPath] };
}

export function responseFor(scene, request) {
  const { origin: source, pathname } = new URL(request.url());
  assert.equal(source, origin);
  const { first, second } = scene;
  if (request.method() === "GET") {
    if (pathname === accountPath) return account(scene);
    if (pathname === scene.mismatch) return { json: second.member[pathname] };
    if (pathname === readerPath && scene.gate?.path === readerPath) {
      assert(scene.current === first);
      const query = Object.fromEntries(new URL(request.url()).searchParams);
      assert.deepEqual(query, { view: "event", event_id: first.eventId, version: "draft" });
      scene.actions.push("reader");
      const profile = projection(first.draft.profile, "event", first.eventId);
      return { json: { profile, viewer: "event", version: "draft" } };
    }
    return;
  }
  const action = actions.get(pathname);
  assert(action, "出现未登记的写入");
  scene.actions.push(action);
  assert(scene.current === first, "换号后仍从原预览发出写入");
  const reply = respond(first, request);
  if (pathname === scene.mismatch) reply.json.owner_id = second.owner;
  return reply;
}

async function deliver(scene, route) {
  const request = route.request();
  const path = new URL(request.url()).pathname;
  const gate = scene.gate?.path === path ? scene.gate : undefined;
  try {
    const answer = responseFor(scene, request);
    if (!answer) return route.fallback();
    if (gate) {
      scene.gate = undefined;
      gate.arrived.resolve(request);
      await gate.release.promise;
    }
    await route.fulfill(answer);
  } catch (error) {
    if (!request.failure()) scene.failure ??= error;
    await route.abort().catch(() => {});
  } finally {
    gate?.finished.resolve();
  }
}

export async function routeIdentity(page, scene) {
  await routeSample(page, scene.first, scene.errors);
  await page.route("**/api/**", (route) => deliver(scene, route));
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) scene.navigations++;
  });
  page.on("pageerror", () => scene.errors.push("页面异常"));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    if (
      scene.failedCheck &&
      message.location().url === origin + accountPath &&
      /^Failed to load resource: .*503\b/.test(message.text())
    )
      return;
    scene.errors.push("控制台错误");
  });
}

function bounded(promise) {
  const deadline = Promise.withResolvers();
  const timer = setTimeout(() => deadline.reject(new Error("未收到预定请求")), 12000);
  return Promise.race([promise, deadline.promise]).finally(() => clearTimeout(timer));
}

// 先捕获旧账号产生的响应，等检查完核验中界面或完成另一窗口的操作后才放行。
export async function held(scene, path, start, inspect) {
  const arrived = Promise.withResolvers();
  const release = Promise.withResolvers();
  const finished = Promise.withResolvers();
  scene.gate = { path, arrived, release, finished };
  try {
    await start();
    const request = await bounded(arrived.promise);
    await inspect(request);
  } finally {
    release.resolve();
    if (!scene.gate) await bounded(finished.promise);
    scene.gate = undefined;
  }
}
