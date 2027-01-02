import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { JOIN_POLICIES, startingTemplates } from "@jiaoji/schema";
import { LOGOUT_SIGNAL } from "@jiaoji/web-kit/lib/session";
import {
  applyFill,
  blank,
  eventInfo,
  pickTemplate,
  separateDraft,
} from "../src/create-event/model";
import { publishEvent } from "../src/create-event/publish";
import { openDraft } from "../src/create-event/storage";
import { changeForm, loadForm } from "../src/enrollment/data";
import {
  action,
  eventId,
  example,
  install,
  type memory,
  owner,
  target,
} from "./create-publish-fixture";

it.each(JOIN_POLICIES)("首次选择 %s 的报名方式后，手选或起草类型都保留它", (join) => {
  const preferred = { ...blank(), join, joinChosen: true };
  const other = startingTemplates.find((item) => item.setup.join !== join)!;
  const first = startingTemplates.find((item) => item.setup.join === join)!;
  expect(pickTemplate(other, preferred).join).toBe(join);
  expect(applyFill(preferred, { template_id: other.id, join_policy: other.setup.join }).join).toBe(
    join,
  );
  const explicit = { ...preferred, template: first.id };
  const storage = openDraft(owner);
  storage.save(explicit);
  expect(pickTemplate(other, openDraft(owner).initial).join).toBe(join);
  const defaults = { ...blank(), ...pickTemplate(first) };
  expect(pickTemplate(other, defaults).join).toBe(other.setup.join);
  expect(applyFill(defaults, { template_id: other.id }).join).toBe(other.setup.join);
  const said = applyFill(blank(), { join_policy: join });
  expect(pickTemplate(other, said).join).toBe(join);
});

it.each(JOIN_POLICIES)("发布 %s 只带完整预览和服务器回执，首次填写绑定账号及草稿", async (join) => {
  const form = example(join);
  const setup = { expected_user_id: owner, request_id: form.request };
  const mock = install(form);
  await publishEvent(form, action());
  const writes = mock.calls.filter((call) => call.method !== "GET");
  const publish = writes.find((call) => call.path.endsWith("/publish"))!.body;
  expect(publish).toEqual({
    ...setup,
    template_id: form.template,
    join_policy: join,
    info: eventInfo(form),
    registration: {
      form_version: join === "approval" ? 1 : 0,
      roster_receipt: join === "roster" ? mock.state.receipt : null,
    },
  });
  expect(JSON.stringify(publish)).not.toMatch(/13700000001|AB0021|木叶|活动原话|content|mapping/);
  if (join === "approval")
    expect(writes[1].body).toMatchObject({
      version: 0,
      enabled: true,
      initial_setup: setup,
      questions: [
        { active: true, target: "organizer" },
        { active: true, target: "organizer" },
      ],
    });
  if (join === "roster")
    expect(writes[1].body).toMatchObject({
      initial_setup: setup,
      methods: ["phone", "student"],
      mapping: { 姓名: "name", 手机: "phone", 学号: "student_id" },
      admits: true,
      informed: true,
    });
});

it("导入没回执，即使后来查到回执也不采用，更不会重传", async () => {
  const form = example("roster");
  const mock = install(form, (call, server) => {
    if (call.path.endsWith("/import")) {
      server.handle(call);
      return { added: 2, updated: 0, skipped: 0, issues: [] };
    }
  });
  await expect(publishEvent(form, action())).rejects.toThrow("名单导入回执");
  mock.state.event = { ...mock.state.event, status: "published", code: "MAP234" };
  await expect(publishEvent(form, action(openDraft(owner)))).rejects.toThrow("原名单");
  expect(mock.calls.filter((call) => call.path.endsWith("/import"))).toHaveLength(1);
  expect(mock.calls.some((call) => call.path.endsWith("/publish"))).toBe(false);
});

it("导入响应丢失，刷新查到空名单也不盲目重导", async () => {
  const form = example("roster");
  const mock = install(form, (call) => {
    if (call.path.endsWith("/import")) throw new Error("断网");
  });
  await expect(publishEvent(form, action())).rejects.toThrow("网络");
  const restored = openDraft(owner);
  await expect(publishEvent(restored.initial, action(restored))).rejects.toThrow("原名单");
  expect(mock.calls.filter((call) => call.path.endsWith("/import"))).toHaveLength(1);
  expect(mock.state.event.status).toBe("draft");
});

it("已发布后名单内容被替换，即便行号和尾号一致也不交付旧邀请", async () => {
  const form = example("roster");
  const mock = install(form, (call, { state }) => {
    if (call.path.endsWith("/publish")) state.receipt = randomUUID();
  });
  for (let pass = 0; pass < 2; pass++)
    await expect(publishEvent(form, action())).rejects.toMatchObject({
      publication: "confirmed",
      message: expect.stringMatching(/活动已发布.*原名单/),
    });
  expect(mock.calls.filter((call) => call.path.endsWith("/publish"))).toHaveLength(1);
});

it.each([true, false])("题目相同但版本变化也要拦下，发布后 = %s", async (published) => {
  const form = example("approval");
  const mock = install(form, (call, { state }) => {
    if (call.path !== target + "/roster/form" || call.method !== "GET") return;
    if (state.form && (state.event.status === "published") === published)
      return { form: { ...state.form, version: 2 } };
  });
  for (let pass = 0; pass < 2; pass++)
    await expect(publishEvent(form, action(openDraft(owner)))).rejects.toMatchObject({
      publication: published ? "confirmed" : "conflict",
      message: expect.stringContaining("报名题版本"),
    });
  expect(mock.state.event.status).toBe(published ? "published" : "draft");
  expect(mock.calls.filter((call) => call.method === "PUT")).toHaveLength(1);
});

it.each(["切换账号", "网络中断", "返回空值"])(
  "已发布后核对账号时%s，明确进度并且不交付邀请",
  async (reason) => {
    const form = example("open");
    const mock = install(form, (call, { state }) => {
      if (state.event.status !== "published" || call.path !== "/api/account/me") return;
      if (reason === "网络中断") throw new Error("断网");
      if (reason === "返回空值") return Response.json(null);
      return { id: randomUUID() };
    });
    const attempt = publishEvent(form, action());
    await expect(attempt).rejects.toMatchObject({
      publication: "confirmed",
      href: "/organizer/" + eventId,
      message: expect.stringMatching(/活动已发布.*核对登录账号/),
    });
    await expect(attempt).rejects.not.toThrow(/MAP234|重发|重试/);
    expect(mock.state.event.status).toBe("published");
  },
);

it("活动在发布事务前被修改，提供原场核对入口，保留草稿", async () => {
  const form = example("open");
  const context = action();
  context.storage.save(form);
  install(form, (call) => {
    if (call.path.endsWith("/publish"))
      return Response.json({ error: { code: "conflict", message: "有变更" } }, { status: 409 });
  });
  await expect(publishEvent(form, context)).rejects.toMatchObject({
    publication: "conflict",
    href: "/organizer/" + eventId,
    message: expect.stringContaining("核对原活动"),
  });
  expect(openDraft(owner).initial).toEqual(form);
});

it("预览没有的可选字段也不能被默默带入发布", async () => {
  const form = { ...example(), capacity: "" };
  const mock = install(form);
  mock.state.event.info.waitlist_enabled = false;
  await expect(publishEvent(form, action())).rejects.toThrow("原稿与当前预览不一致");
  expect(mock.calls.some((call) => call.path.endsWith("/publish"))).toBe(false);
});

it("临时输入、行号和回执只在当前标签页，退出账号能单独清掉", async () => {
  const form = example("roster");
  const context = action();
  const mock = install(form);
  await publishEvent(form, context);
  const local = (localStorage as unknown as ReturnType<typeof memory>).data;
  const raw = [...local.values()].join("");
  expect(raw).not.toMatch(/13700000001|木叶|AB0021|receipt/);
  expect(raw).not.toContain(mock.state.receipt);
  for (const row of mock.state.roster.entries) expect(raw).not.toContain(row.id);
  context.storage.clearRoster();
  expect(openDraft(owner).initial).toMatchObject({
    title: form.title,
    roster: "",
    informed: false,
  });
  expect(context.storage.verifiedReceipt(form, eventId, mock.state.roster)).toBeNull();
});

it("读取、设置报名题的请求跟随所在页面一起终止", async () => {
  const controller = new AbortController();
  const seen: AbortSignal[] = [];
  vi.stubGlobal("fetch", async (_path: string, init: RequestInit) => {
    seen.push(init.signal!);
    return Response.json({ form: null });
  });
  await loadForm(eventId, controller.signal);
  await changeForm(eventId, { enabled: true, questions: [], version: 0 }, controller.signal);
  expect(seen).toHaveLength(2);
  controller.abort();
  expect(seen.every((signal) => signal.aborted)).toBe(true);
});

it("首写明确整批拒绝时，能在原稿更正后继续导入", async () => {
  const form = example("roster");
  let rejected = false;
  const mock = install(form, (call) => {
    if (rejected || !call.path.endsWith("/import")) return;
    rejected = true;
    return Response.json(
      { error: { code: "validation_failed", message: "请核对第 1 行" } },
      { status: 422 },
    );
  });
  const wrong = { ...form, roster: form.roster.replace("AB0021", "AB0020") };
  await expect(publishEvent(wrong, action())).rejects.toThrow("第 1 行");
  const restored = openDraft(owner);
  expect(restored.hasImport(wrong)).toBe(false);
  await expect(publishEvent(form, action(restored))).resolves.toMatchObject({ code: "MAP234" });
  expect(mock.calls.filter((call) => call.path.endsWith("/import"))).toHaveLength(2);
});

it("已收到回执，随后读取行号时断线，原标签页恢复后不再导入", async () => {
  const form = example("roster");
  let interrupted = false;
  const mock = install(form, (call, { state }) => {
    if (!interrupted && state.roster.total && call.path.endsWith("/roster")) {
      interrupted = true;
      throw new Error("离线");
    }
  });
  await expect(publishEvent(form, action())).rejects.toThrow("网络");
  const restored = openDraft(owner);
  await expect(publishEvent(restored.initial, action(restored))).resolves.toMatchObject({
    code: "MAP234",
  });
  expect(mock.calls.filter((call) => call.path.endsWith("/import"))).toHaveLength(1);
  expect(mock.calls.find((call) => call.path.endsWith("/publish"))!.body).toMatchObject({
    registration: { roster_receipt: mock.state.receipt },
  });
});

it.each(["confirmed", "possible"] as const)(
  "刷新页面能区分上次的发布进度 %s，另办时清除",
  (status) => {
    const form = example("roster");
    const context = action();
    context.storage.save(form, status);
    const refreshed = openDraft(owner);
    expect(refreshed.publication).toBe(status);
    refreshed.save(separateDraft(refreshed.initial));
    expect(openDraft(owner).publication).toBeUndefined();
  },
);

it.each(["换号", "其他标签页已退出"])("%s 后重新挂载，清空原名单和告知记录", (change) => {
  const form = example("roster");
  action().storage.save(form);
  if (change === "换号") openDraft(randomUUID());
  else localStorage.setItem(LOGOUT_SIGNAL, "100");
  expect(openDraft(owner).initial).toMatchObject({
    title: form.title,
    roster: "",
    informed: false,
  });
  expect(sessionStorage.length).toBe(0);
});

it("退出之后旧请求迟到也不能把清空的名单重新写回本标签页", () => {
  const form = example("roster");
  const { storage } = action();
  storage.save(form);
  storage.clearRoster();
  localStorage.setItem(LOGOUT_SIGNAL, "100");
  expect(storage.current()).toBe(false);
  expect(storage.save(form, "confirmed")).toContain("刷新");
  expect(sessionStorage.length).toBe(0);
});

it("不使用名单的已发布旧场若保留核验配置，也不能视为同一预览", async () => {
  const form = example("open");
  const mock = install(form);
  mock.state.roster.methods = ["student"];
  mock.state.event = { ...mock.state.event, status: "published", code: "MAP234" };
  await expect(publishEvent(form, action())).rejects.toThrow("已发布，但原名单");
});
