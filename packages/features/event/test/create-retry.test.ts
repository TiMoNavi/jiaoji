import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { startingTemplates } from "@jiaoji/schema";
import { separateDraft, type Form } from "../src/create-event/model";
import { DraftConflict, publishEvent } from "../src/create-event/publish";
import { openDraft } from "../src/create-event/storage";
import {
  action,
  eventId,
  example,
  install,
  memory,
  owner,
  roster,
  target,
  type Mock,
} from "./create-publish-fixture";

async function interrupted(form: Form, published = true) {
  const context = action();
  expect(context.storage.save(form)).toBe("");
  let once = true;
  const mock = install(form, (call, mock) => {
    if (once && call.path === target + "/publish") {
      once = false;
      if (published) mock.handle(call);
      throw new Error("断开网络");
    }
  });
  await expect(publishEvent(form, context)).rejects.toMatchObject({
    message: expect.stringContaining("可能已经发布"),
    href: "/organizer/" + eventId,
  });
  mock.calls.length = 0;
  return mock;
}

function onlyLookup(mock: Mock) {
  const writes = mock.calls.filter((call) => call.method !== "GET");
  expect(writes.map((call) => call.path)).toEqual(["/api/events"]);
}

it.each([["reason"], ["teammates"], []].map((questions) => ({ questions })))(
  "报名题修改或清空后，找回已发布的活动只核对，保留新输入（%#）",
  async ({ questions }) => {
    const form = example("approval");
    const mock = await interrupted(form);
    const changed = { ...form, questions };
    action().storage.save(changed);
    await expect(publishEvent(changed, action())).rejects.toMatchObject({
      message: expect.stringMatching(/活动已发布.*报名题/),
      href: "/organizer/" + eventId,
    });
    expect(openDraft(owner).initial).toEqual(changed);
    onlyLookup(mock);
  },
);

it("已发布后补选原本没有的报名题，不能在原场新建问卷", async () => {
  const form = example("approval");
  const mock = await interrupted({ ...form, questions: [] });
  await expect(publishEvent(form, action())).rejects.toThrow("已发布，但报名题");
  expect(mock.state.form).toBeNull();
  onlyLookup(mock);
});

it("断网后问卷没改，可以只读找回已发布的邀请", async () => {
  const form = example("approval");
  const mock = await interrupted(form);
  await expect(publishEvent(form, action())).resolves.toMatchObject({ code: "MAP234" });
  expect(mock.calls.map((call) => call.path)).toContain(target + "/roster/form");
  onlyLookup(mock);
});

it.each([true, false])(
  "同名同尾号换了手机号，原场已发布为 %s，均不追加或发布",
  async (published) => {
    const form = example("roster");
    const mock = await interrupted(form, published);
    const changed = { ...form, roster: form.roster.replace("13700000001", "13755550001") };
    const context = action();
    context.storage.save(changed);
    await expect(publishEvent(changed, context)).rejects.toMatchObject({
      href: "/organizer/" + eventId,
      message: expect.stringMatching(published ? /已发布.*原名单/ : /原名单/),
    });
    const restored = openDraft(owner);
    expect(restored.initial).toEqual(changed);
    await expect(publishEvent(restored.initial, action(restored))).rejects.toThrow("原名单");
    expect(mock.calls.filter((call) => call.method !== "GET").map((call) => call.path)).toEqual([
      "/api/events",
      "/api/events",
    ]);
  },
);

it("已发布后名单改了学号，不能把原场当新预览，也不能覆盖名单", async () => {
  const form = example("roster");
  const mock = await interrupted(form);
  const changed = { ...form, roster: form.roster.replace("AB0021", "AB0022") };
  await expect(publishEvent(changed, action())).rejects.toThrow("活动已发布，但原名单");
  onlyLookup(mock);
});

it("原标签页刷新能沿用已导入的整份名单，重试只发布草稿", async () => {
  const form = example("roster");
  const mock = await interrupted(form, false);
  const restored = openDraft(owner);
  expect(restored.initial).toEqual(form);
  await expect(publishEvent(restored.initial, action(restored))).resolves.toMatchObject({
    code: "MAP234",
  });
  const writes = mock.calls.filter((call) => call.method !== "GET").map((call) => call.path);
  expect(writes).toEqual(["/api/events", target + "/publish"]);
  const regular = (localStorage as unknown as ReturnType<typeof memory>).data;
  expect([...regular.values()].join("")).not.toMatch(/木叶|AB0021|13700000001|receipt/);
  restored.save(null);
  expect(openDraft(owner).restored).toBe(false);
  expect((sessionStorage as unknown as ReturnType<typeof memory>).data.size).toBe(0);
});

it("已发布后有人报名或名单顺序发生变化，仍能找回同一份邀请", async () => {
  const form = example("roster");
  const mock = await interrupted(form);
  mock.state.roster.entries.reverse();
  mock.state.roster.claimed = 1;
  mock.state.roster.entries[0].status = "claimed";
  await expect(publishEvent(form, action())).resolves.toMatchObject({ code: "MAP234" });
  onlyLookup(mock);
});

it("名单行号被替换，即便姓名和尾号相同也不能继续确认", async () => {
  const form = example("roster");
  const mock = await interrupted(form);
  mock.state.roster.entries[1].id = randomUUID();
  await expect(publishEvent(form, action())).rejects.toThrow("原名单");
  onlyLookup(mock);
});

it("换标签页重新粘贴同尾号号码，不能借用原页的确认记录，切账号不带名单", async () => {
  const form = example("roster");
  const mock = await interrupted(form, false);
  expect(openDraft(randomUUID()).restored).toBe(false);
  vi.stubGlobal("sessionStorage", memory());
  const other = openDraft(owner);
  expect(other.initial).toMatchObject({ roster: "", informed: false });
  other.save(form);
  await expect(publishEvent(form, action(other))).rejects.toThrow("原名单");
  onlyLookup(mock);
});

it("整份名单已经导入但没有收到回应，不通过重传名单来猜测结果", async () => {
  const form = example("roster");
  const mock = install(form, (call, mock) => {
    if (call.path === target + "/roster/import") {
      mock.handle(call);
      throw new Error("回应中断");
    }
  });
  await expect(publishEvent(form, action())).rejects.toThrow("网络");
  await expect(publishEvent(form, action())).rejects.toThrow("原名单");
  expect(mock.calls.filter((call) => call.path.endsWith("/import"))).toHaveLength(1);
  expect(mock.state.event.status).toBe("draft");
});

it("只有部分名单入库，删掉出错行后也不能追加同名同尾号的另一人", async () => {
  const form = example("roster");
  const mock = install(form, (call, { state }) => {
    if (!call.path.endsWith("/import")) return;
    const current = roster();
    state.roster = { ...current, methods: ["phone"], total: 1, entries: [current.entries[1]] };
    return { added: 1, updated: 0, skipped: 0, issues: [{ row: 2, message: "学号格式不对" }] };
  });
  await expect(publishEvent(form, action())).rejects.toThrow("第 1 行");
  mock.calls.length = 0;
  const changed = { ...form, roster: "小星 13755550001" };
  await expect(publishEvent(changed, action())).rejects.toThrow("原名单");
  onlyLookup(mock);
});

it("已发布后暂时读不到名单，标明已发布并保留原活动入口，恢复后只凭原记录核对", async () => {
  const form = example("roster");
  let once = true;
  const mock = install(form, (call, { state }) => {
    if (once && state.event.status === "published" && call.path === target + "/roster") {
      once = false;
      throw new Error("回应中断");
    }
  });
  await expect(publishEvent(form, action())).rejects.toMatchObject({
    message: expect.stringMatching(/活动已发布.*核对/),
    href: "/organizer/" + eventId,
  });
  mock.calls.length = 0;
  await expect(publishEvent(form, action())).resolves.toMatchObject({ code: "MAP234" });
  onlyLookup(mock);
});

it("已有名单冲突时不先修改报名问卷", async () => {
  const form = example("approval");
  const mock = install(form);
  mock.state.roster = roster();
  await expect(publishEvent(form, action())).rejects.toThrow("原名单");
  onlyLookup(mock);
});

it.each(["名称", "时间", "谁能来", "地点", "模板"])(
  "最终发布返回不同的%s时提示原活动已发布",
  async (field) => {
    const form = example("open");
    const mock = install(form, (call, { state }) => {
      if (call.path !== target + "/publish") return;
      if (field === "名称") state.event.info.title = "隔壁的纸桥";
      if (field === "时间")
        state.event.info = { ...state.event.info, time_pending: false, untimed: true };
      if (field === "谁能来") state.event.join_policy = "approval";
      if (field === "地点") state.event.info.location = "另一间教室";
      if (field === "模板") state.event.template_id = startingTemplates[1].id;
    });
    await expect(publishEvent(form, action())).rejects.toMatchObject({
      href: "/organizer/" + eventId,
      message: expect.stringMatching(/已发布.*不同/),
    });
    expect(mock.state.event.status).toBe("published");
  },
);

it("最后发布时被改了问卷，保留输入并提示已发布，不能自动再写问卷", async () => {
  const form = example("approval");
  const mock = install(form, (call, { state }) => {
    if (call.path === target + "/publish") state.form = null;
  });
  await expect(publishEvent(form, action())).rejects.toThrow("活动已发布，但报名题");
  expect(mock.calls.filter((call) => call.method === "PUT")).toHaveLength(1);
});

it("原草稿在补写报名题前已被另一页发布，只读核对，不能再补写", async () => {
  const form = example("approval");
  const mock = install(form, (call, { state }) => {
    if (call.path === target && call.method === "GET")
      state.event = { ...state.event, status: "published", code: "MAP234" };
  });
  await expect(publishEvent(form, action())).rejects.toThrow("已发布，但报名题");
  onlyLookup(mock);
});

it("换模板遇到建场编号冲突，提供原场查找入口，另办保留输入并重置告知", async () => {
  const form = example("roster");
  const changed = { ...form, template: startingTemplates[1].id };
  const mock = install(changed, (call) => {
    if (
      call.path === "/api/events" &&
      (call.body as { request_id: string }).request_id === form.request
    )
      return Response.json({ error: { code: "conflict", message: "编号已使用" } }, { status: 409 });
  });
  const context = action();
  context.storage.save(changed);
  const attempt = publishEvent(changed, context);
  await expect(attempt).rejects.toBeInstanceOf(DraftConflict);
  await expect(attempt).rejects.toMatchObject({
    href: "/events",
    message: expect.stringMatching(/保留.*核对/),
  });
  onlyLookup(mock);
  const current = openDraft(owner).initial;
  expect(current).toEqual(changed);
  const separate = separateDraft(current);
  expect(separate.request).not.toBe(form.request);
  expect(separate).toEqual({ ...changed, request: separate.request, informed: false });
  await expect(publishEvent(separate, context)).rejects.toThrow("核对");
  onlyLookup(mock);
  await expect(publishEvent({ ...separate, informed: true }, context)).resolves.toMatchObject({
    code: "MAP234",
  });
});
