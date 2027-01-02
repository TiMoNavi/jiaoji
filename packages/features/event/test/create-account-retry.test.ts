import { randomUUID } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LOGOUT_SIGNAL } from "@jiaoji/web-kit/lib/session";
import { openDraft } from "../src/create-event/storage";
import { useWorkflow } from "../src/create-event/workflow";
import { CreateWizard } from "../src/create-event/wizard";
import { action, example, install, owner, target } from "./create-publish-fixture";

// 只模拟 React 的挂载和重新渲染。工作流、存储、接口错误和三屏分支走实际代码。
const view = vi.hoisted(() => ({
  slots: [] as unknown[],
  index: 0,
  stop: undefined as undefined | (() => void),
}));
vi.mock("react", async (load) => ({
  ...(await load<Record<string, unknown>>()),
  useCallback: (fn: unknown) => fn,
  useEffect(effect: () => () => void) {
    view.stop ??= effect();
  },
  useRef(initial: unknown) {
    return (view.slots[view.index++] ??= { current: initial });
  },
  useState(initial: unknown) {
    const index = view.index++;
    if (!(index in view.slots))
      view.slots[index] = typeof initial === "function" ? initial() : initial;
    return [
      view.slots[index],
      (next: unknown) => {
        view.slots[index] = typeof next === "function" ? next(view.slots[index]) : next;
      },
    ];
  },
}));

beforeEach(() => vi.stubGlobal("window", new EventTarget()));
afterEach(() => {
  view.stop?.();
  view.slots = [];
  view.stop = undefined;
});

function render() {
  view.index = 0;
  return useWorkflow(owner);
}

async function publish() {
  const current = render();
  current.next();
  await setImmediate();
  return current;
}

function page() {
  view.index = 0;
  return CreateWizard({ owner });
}

function denied(status: number) {
  const code = new Map([
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [409, "conflict"],
  ]).get(status);
  return Response.json({ error: { code, message: "登录账号已变化" } }, { status });
}

function start() {
  const form = example("roster");
  action().storage.save(form);
  return form;
}

function expectStopped() {
  expect(render().stale).toContain("账号已变化");
  expect(page().props).not.toHaveProperty("form");
  expect(page().props.stale).toContain("账号已变化");
  expect(render().saved).toBeUndefined();
  expect(sessionStorage.length).toBe(0);
  expect(openDraft(owner).initial).toMatchObject({ roster: "", informed: false });
}

it.each([
  [409, "/api/events"],
  [403, target + "/roster"],
  [404, target + "/roster/form"],
  [409, target + "/roster/import"],
  [409, target + "/publish"],
  [401, "/api/events"],
  [401, target + "/roster"],
  [200, target],
] as const)("核对后换号，%i %s 不得把旧名单当作可继续编辑的草稿", async (status, path) => {
  const form = start();
  const mock = install(form, (call, { state }) => {
    if (path === target + "/roster" && call.path === target + "/roster/form")
      throw new Error("另一项先断线");
    if (call.path !== path) return;
    state.account = randomUUID();
    if (status === 200) return { ...state.event, is_owner: false };
    return denied(status);
  });
  const old = await publish();
  expect(localStorage.getItem(LOGOUT_SIGNAL)).toBeNull();
  expectStopped();
  old.edit({ title: "迟到的修改" });
  old.next();
  window.dispatchEvent(new Event("focus"));
  await setImmediate();
  expectStopped();
  expect(openDraft(owner).initial.title).toBe(form.title);
  expect(mock.calls.filter((call) => call.path === "/api/events")).toHaveLength(1);
});

it("同账号遇到编号冲突，可修改，复核仅增加一次读取", async () => {
  const form = start();
  const mock = install(form, (call) => (call.path === "/api/events" ? denied(409) : undefined));
  await publish();
  expect(mock.calls.map((call) => call.path)).toEqual([
    "/api/account/me",
    "/api/events",
    "/api/account/me",
  ]);
  expect(render().conflict?.href).toBe("/events");
  expect(page().props.className).toContain("ce-flow");
  render().edit({ title: "留在同一份草稿" });
  expect(openDraft(owner).initial).toMatchObject({ title: "留在同一份草稿", roster: form.roster });
});

it.each(["断线", "空响应", "无效编号"])(
  "冲突后核对账号时%s，重试只读账号，确认本人再恢复",
  async (kind) => {
    const form = start();
    let failed = false;
    const mock = install(form, (call) => {
      if (call.path === "/api/events") {
        failed = true;
        return denied(409);
      }
      if (failed && call.path === "/api/account/me") {
        if (kind === "断线") throw new Error("断线");
        return kind === "空响应" ? Response.json(null) : { id: "未知" };
      }
    });
    const old = await publish();
    expect(page().props.stale).toContain("暂时无法核对");
    expect(page().props).not.toHaveProperty("form");
    expect(render().busy).toBe(false);
    old.edit({ title: "核对失败后迟到的修改" });
    old.next();
    await setImmediate();
    expect(openDraft(owner).initial).toEqual(form);
    expect(mock.calls.filter((call) => call.path === "/api/events")).toHaveLength(1);
    failed = false;
    mock.calls.length = 0;
    await page().props.retry();
    expect(mock.calls.map((call) => call.path)).toEqual(["/api/account/me"]);
    expect(page().props.className).toContain("ce-flow");
    expect(render().form).toEqual(form);
  },
);

it("首次复核异常后重试发现换号，清掉名单且不能恢复旧页", async () => {
  const form = start();
  let offline = true;
  const mock = install(form, () => {
    if (offline) throw new Error("断线");
  });
  await publish();
  expect(mock.calls.map((call) => call.path)).toEqual(["/api/account/me"]);
  offline = false;
  const retry = page().props.retry;
  mock.state.account = randomUUID();
  await retry();
  expectStopped();
  mock.state.account = owner;
  await retry();
  expectStopped();
});

function holdResponse(path: string, occurrence = 1) {
  const pending = Promise.withResolvers<void>();
  const request = fetch;
  vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
    const response = await request(input, init);
    if (input === path && --occurrence === 0) await pending.promise;
    return response;
  });
  return pending.resolve;
}

function signOut() {
  window.dispatchEvent(Object.assign(new Event("storage"), { key: LOGOUT_SIGNAL }));
}

it("409 后等待账号期间不显示表单，退出后迟到的本人响应不能解锁", async () => {
  const form = start();
  install(form, (call) => (call.path === "/api/events" ? denied(409) : undefined));
  const release = holdResponse("/api/account/me", 2);
  const old = await publish();
  expect(page().props.children).toContain("正在核对账号");
  old.edit({ title: "核对期间迟到的修改" });
  expect(openDraft(owner).initial).toEqual(form);
  signOut();
  expectStopped();
  release();
  await setImmediate();
  expectStopped();
});

it.each(["/roster/import", "/publish"])(
  "退出时 %s 已发送，迟到的成功响应不能恢复名单或邀请",
  async (suffix) => {
    const form = start();
    const mock = install(form);
    const release = holdResponse(target + suffix);
    const old = await publish();
    expect(mock.calls.at(-1)?.path).toBe(target + suffix);
    signOut();
    const stored = localStorage.getItem(localStorage.key(0)!);
    release();
    await setImmediate();
    expectStopped();
    expect(old.storage.save(form)).toContain("刷新");
    expect(localStorage.getItem(localStorage.key(0)!)).toBe(stored);
    expect(openDraft(owner).hasImport(form)).toBe(true);
    expect(mock.calls.at(-1)?.path).toBe(target + suffix);
  },
);

it.each([403, 404, 409])("已发布后回读名单被拒绝 %i，换号后不再交付邀请", async (status) => {
  const form = start();
  const mock = install(form, (call, { state }) => {
    if (state.event.status !== "published") return;
    if (call.path === target + "/roster/form") throw new Error("问卷先断线");
    if (call.path !== target + "/roster") return;
    state.account = randomUUID();
    return denied(status);
  });
  await publish();
  expectStopped();
  expect(page().props.publication).toBe("confirmed");
  expect(openDraft(owner).publication).toBe("confirmed");
  expect(mock.calls.filter((call) => call.path.endsWith("/publish"))).toHaveLength(1);
});

it("已发布后核对账号断网，重试成功也只提示核对已发布活动", async () => {
  const form = start();
  let offline = true;
  const mock = install(form, (call, { state }) => {
    if (offline && state.event.status === "published" && call.path === "/api/account/me")
      throw new Error("断线");
  });
  await publish();
  expect(page().props.publication).toBe("confirmed");
  expect(page().props.stale).toContain("暂时无法核对");
  offline = false;
  mock.calls.length = 0;
  await page().props.retry();
  expect(mock.calls.map((call) => call.path)).toEqual(["/api/account/me"]);
  expect(render().conflict?.publication).toBe("confirmed");
  expect(render().saved).toBeUndefined();
  expect(page().type).toBe("section");
});

it("名单发布正常完成，原有账号核对之外没有额外读取", async () => {
  const form = start();
  const mock = install(form);
  const old = await publish();
  old.edit({ title: "不再写回" });
  old.next();
  await setImmediate();
  expect(openDraft(owner).restored).toBe(false);
  expect(render().saved?.status).toBe("published");
  expect(mock.calls.filter((call) => call.path === "/api/account/me")).toHaveLength(5);
  expect(sessionStorage.length).toBe(0);
});

it("同账号正式发布遇到冲突，仍可核对原稿并重试，名单只导入一次", async () => {
  const form = start();
  let once = true;
  const mock = install(form, (call) => {
    if (once && call.path === target + "/publish") {
      once = false;
      return denied(409);
    }
  });
  await publish();
  expect(render().conflict?.publication).toBe("conflict");
  expect(openDraft(owner).publication).toBeUndefined();
  expect(page().props.className).toContain("ce-flow");
  render().edit({ title: form.title });
  expect(render().conflict).toBeUndefined();
  await publish();
  expect(render().saved?.status).toBe("published");
  expect(mock.calls.filter((call) => call.path.endsWith("/import"))).toHaveLength(1);
});

it("起草被拒绝后发现换号，不能把前一个账号的名单和草稿带到新账号", async () => {
  const form = { ...example("roster"), step: 1 as const };
  action().storage.save(form);
  const mock = install(form, (call, { state }) => {
    if (call.path !== "/api/events/ai-draft") return;
    state.account = randomUUID();
    return denied(403);
  });
  render().fill();
  await setImmediate();
  expectStopped();
  expect(mock.calls.map((call) => call.path)).toEqual([
    "/api/account/me",
    "/api/events/ai-draft",
    "/api/account/me",
  ]);
});

function refuseThenDisconnect(suffix: string, status: number) {
  const form = start();
  let offline = false;
  let refused = false;
  const mock = install(form, (call) => {
    if (!refused && call.path === target + suffix) {
      refused = offline = true;
      return denied(status);
    }
    if (offline && call.path === "/api/account/me") throw new Error("断线");
  });
  return { form, mock, reconnect: () => (offline = false) };
}

it.each([
  [403, "/publish"],
  [404, "/publish"],
  [409, "/publish"],
  [403, "/roster/import"],
  [404, "/roster/import"],
  [409, "/roster/import"],
] as const)(
  "%i 明确拒绝 %s 后复核断线，本人能回到原稿修正，重试不自动写入",
  async (status, suffix) => {
    const { form, mock, reconnect } = refuseThenDisconnect(suffix, status);
    const importing = suffix === "/roster/import";
    const roster = importing ? form.roster.replace("AB0021", "AB0020") : form.roster;
    render().edit({ roster });
    await publish();
    expect(page().props.stale).toContain("暂时无法核对");
    expect(page().props).not.toHaveProperty("form");
    expect(openDraft(owner).publication).toBeUndefined();
    expect(openDraft(owner).hasImport(form)).toBe(suffix === "/publish");
    reconnect();
    const count = mock.calls.length;
    await page().props.retry();
    expect(mock.calls.slice(count).map((call) => call.path)).toEqual(["/api/account/me"]);
    expect(page().props.className).toContain("ce-flow");
    expect(render().form).toEqual({ ...form, roster });
    expect(render().conflict?.publication).toBe("conflict");
    render().edit({ roster: form.roster });
    await publish();
    expect(render().saved?.status).toBe("published");
    const sent = mock.calls.map((call) => call.path);
    expect(sent.filter((path) => path.endsWith("/import"))).toHaveLength(importing ? 2 : 1);
    expect(sent.filter((path) => path.endsWith("/publish"))).toHaveLength(importing ? 1 : 2);
  },
);

it("明确拒绝后复核断线，换了账号再重试始终不展示旧资料", async () => {
  const { mock, reconnect } = refuseThenDisconnect("/publish", 409);
  await publish();
  const count = mock.calls.length;
  reconnect();
  mock.state.account = randomUUID();
  await page().props.retry();
  expectStopped();
  expect(mock.calls.slice(count).map((call) => call.path)).toEqual(["/api/account/me"]);
});

it("发布响应丢失时仍须核对结果，不能当作明确拒绝继续编辑或重发", async () => {
  const form = start();
  const mock = install(form, (call, service) => {
    if (call.path !== target + "/publish") return;
    service.handle(call);
    throw new Error("断线");
  });
  const old = await publish();
  const count = mock.calls.length;
  old.edit({ title: "不能擦掉发布结果" });
  old.next();
  await setImmediate();
  expect(mock.calls).toHaveLength(count);
  expect(openDraft(owner).publication).toBe("possible");
  expect(render().conflict?.publication).toBe("possible");
  expect(page().type).toBe("section");
  expect(mock.calls.filter((call) => call.path.endsWith("/publish"))).toHaveLength(1);
});
