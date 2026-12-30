import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  DEFAULT_EVENT_SETTINGS,
  EventCreate,
  JOIN_POLICIES,
  RegistrationFormChange,
  RosterImport,
  joinOptions,
  startingTemplates,
  type JoinPolicy,
  type OwnedEvent,
  type RosterOverview,
} from "@jiaoji/schema";
import {
  blank,
  eventInfo,
  groups,
  pickTemplate,
  selected,
  type Form,
} from "../src/create-event/model";
import { autofill, publishEvent } from "../src/create-event/publish";
import { invitation } from "../src/create-event/success";

const owner = randomUUID();
const eventId = randomUUID();
const target = "/api/events/" + eventId;
const action = () => ({ owner, signal: new AbortController().signal, assertCurrent: vi.fn() });
beforeEach(() => vi.stubGlobal("document", {}));
afterEach(() => vi.unstubAllGlobals());

function example(join: JoinPolicy = "open", template = startingTemplates[0]): Form {
  return {
    ...blank(),
    ...pickTemplate(template),
    join,
    title: "竹林纸桥",
    location: "地点待定",
    step: 3,
    mode: "pending",
    capacity: "18",
    idea: "活动原话",
    questions: ["reason", "skills"],
    roster: "木叶 学号 AB0021\n小星 13700000001",
    informed: true,
  };
}

function activity(form: Form): OwnedEvent {
  return {
    status: "draft",
    id: eventId,
    code: null,
    kind: selected(form)!.kind,
    template_id: form.template,
    join_policy: form.join!,
    is_owner: true,
    audience: "",
    announcement: "",
    people_visibility: "members",
    registration_paused: false,
    join_deadline: null,
    info: eventInfo(form),
    settings: DEFAULT_EVENT_SETTINGS,
    member_count: 0,
    pending_count: 0,
  };
}

function roster(): RosterOverview {
  const common = { duties: [], status: "unclaimed" as const, claimant: null, applications: [] };
  return {
    admits: true,
    methods: ["phone", "student"],
    total: 2,
    claimed: 0,
    awaiting: 0,
    entries: [
      { ...common, id: randomUUID(), name: "木叶", student_id: "AB0021", phone_tail: null },
      { ...common, id: randomUUID(), name: "小星", student_id: null, phone_tail: "0001" },
    ],
  };
}

type Call = { method: string; path: string; body: unknown };
function service(form: Form) {
  const calls: Call[] = [];
  const event = activity(form);
  const state = {
    event,
    account: owner,
    form: null as unknown,
    roster: { ...roster(), total: 0, methods: [], entries: [] } as RosterOverview,
  };
  function handle(call: Call) {
    const { method, path, body } = call;
    if (path === "/api/account/me") return { id: state.account };
    if (path === "/api/events" && method === "POST") return state.event;
    if (path === target && method === "GET") return state.event;
    if (path === target + "/roster/form") {
      if (method === "PUT")
        state.form = { ...RegistrationFormChange.parse(body), event_id: eventId, version: 1 };
      return { form: state.form };
    }
    if (path === target + "/roster") return state.roster;
    if (path === target + "/roster/import") {
      RosterImport.parse(body);
      const previous = state.roster.total;
      state.roster = roster();
      return { added: 2 - previous, updated: previous, skipped: 0, issues: [] };
    }
    if (path === target + "/publish") {
      state.event = { ...state.event, status: "published", code: "MAP234" };
      return state.event;
    }
    throw new Error("意外请求 " + path);
  }
  return { calls, state, handle };
}

type Mock = ReturnType<typeof service>;
type Override = (call: Call, mock: Mock) => unknown;
function install(form: Form, override?: Override) {
  const mock = service(form);
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    const call = { path, method: init.method!, body };
    mock.calls.push(call);
    return Response.json(override?.(call, mock) ?? mock.handle(call));
  });
  return mock;
}

function verifyInvitation(result: OwnedEvent, join: JoinPolicy, mock: Mock) {
  const message = invitation(result, "https://local.invalid/e/MAP234");
  expect(message).toContain(joinOptions[join].button + "：https://local.invalid/e/MAP234");
  expect(message).toContain("时间待定");
  expect(message).not.toMatch(/木叶|13700000001|活动原话/);
  if (join === "roster") expect(message).not.toContain("候补");
  if (join === "approval")
    expect(mock.state.form).toMatchObject({
      version: 1,
      enabled: true,
      questions: [
        { id: "reason", label: "为什么想来", target: "organizer", required: true },
        { id: "skills", label: "会什么", target: "organizer", required: true },
      ],
    });
}

it("所有已登记的类型与谁能来均可从空现场发布，起草原话和名单不进入建场信息", async () => {
  for (const group of groups)
    for (const template of group.templates)
      for (const join of JOIN_POLICIES) {
        const form = example(join, template);
        const mock = install(form);
        const result = await publishEvent(form, action());
        const packet = mock.calls.find((call) => call.path === "/api/events")!.body;
        expect(packet).toMatchObject({
          expected_user_id: owner,
          request_id: form.request,
          join_policy: join,
          template_id: template.id,
        });
        expect(EventCreate.parse(packet)).toMatchObject({
          time_pending: true,
          description: "",
          location: "地点待定",
        });
        expect(JSON.stringify(packet)).not.toMatch(/木叶|13700000001|AB0021|活动原话/);
        const writes = mock.calls.filter((call) => call.method !== "GET").map((call) => call.path);
        expect(writes).toEqual([
          "/api/events",
          ...(join === "approval"
            ? [target + "/roster/form"]
            : join === "roster"
              ? [target + "/roster/import"]
              : []),
          target + "/publish",
        ]);
        expect(result).toMatchObject({ status: "published", code: "MAP234", is_owner: true });
        verifyInvitation(result, join, mock);
      }
});

it("AI 只收主办方的一句话，只取 fill，不能发布也不能把旧建议当作事实", async () => {
  const answer = {
    title: "旧稿",
    kind: startingTemplates[0].kind,
    location: "编的地点",
    fill: { title: "竹林纸桥" },
  };
  const mock = install(example("roster"), (call) =>
    call.path === "/api/events/ai-draft" ? answer : undefined,
  );
  const result = await autofill(" 竹林纸桥 ", action());
  expect(result).toEqual({ title: "竹林纸桥" });
  expect(mock.calls.filter((call) => call.method === "POST")).toEqual([
    { method: "POST", path: "/api/events/ai-draft", body: { idea: "竹林纸桥" } },
  ]);
  answer.fill = {} as typeof answer.fill;
  await expect(autofill("竹林纸桥", action())).rejects.toThrow("没有读到");
});

it("无效名单、未告知、不在预览屏均不建场", async () => {
  const form = example("roster");
  const mock = install(form);
  await expect(publishEvent({ ...form, roster: "阿云" }, action())).rejects.toThrow("核对");
  await expect(publishEvent({ ...form, informed: false }, action())).rejects.toThrow("核对");
  await expect(publishEvent({ ...form, step: 2 }, action())).rejects.toThrow("核对");
  expect(mock.calls).toEqual([]);
});

it("中途易主即停，不能把名单交给新账号", async () => {
  const form = example("roster");
  const mock = install(form, (call, { state }) => {
    if (call.path === target + "/roster") state.account = randomUUID();
  });
  await expect(publishEvent(form, action())).rejects.toThrow("登录账号");
  expect(
    mock.calls.some((call) => call.path.endsWith("/import") || call.path.endsWith("/publish")),
  ).toBe(false);
});

it("管理员协助编辑不能发布，原稿被修改也不覆盖", async () => {
  const form = example();
  const mock = install(form);
  mock.state.event.is_owner = false;
  await expect(publishEvent(form, action())).rejects.toThrow("创建者");
  mock.state.event.is_owner = true;
  mock.state.event.info.title = "另一页的新名称";
  await expect(publishEvent(form, action())).rejects.toThrow("原稿");
  expect(mock.calls.every((call) => call.method === "GET" || call.path === "/api/events")).toBe(
    true,
  );
});

it("报名题已保存但发布断网，重试沿用建场编号和原版问题", async () => {
  const form = example("approval");
  let once = true;
  const mock = install(form, (call) => {
    if (once && call.path === target + "/publish") {
      once = false;
      throw new Error("模拟断网");
    }
  });
  await expect(publishEvent(form, action())).rejects.toThrow("网络");
  await expect(publishEvent(form, action())).resolves.toMatchObject({ code: "MAP234" });
  expect(mock.calls.filter((c) => c.method === "PUT")).toHaveLength(1);
  const attempts = mock.calls.filter((c) => c.path === "/api/events");
  expect(attempts).toHaveLength(2);
  for (const attempt of attempts) expect(attempt.body).toMatchObject({ request_id: form.request });
});

it("服务端已发布但响应中断，重试不再次导入或发布", async () => {
  const form = example("roster");
  const mock = install(form, (call, mock) => {
    if (call.path === target + "/publish") {
      mock.handle(call);
      throw new Error("响应丢失");
    }
  });
  await expect(publishEvent(form, action())).rejects.toThrow("网络");
  await expect(publishEvent(form, action())).resolves.toMatchObject({ code: "MAP234" });
  expect(mock.calls.filter((c) => c.path.endsWith("/import"))).toHaveLength(1);
  expect(mock.calls.filter((c) => c.path.endsWith("/publish"))).toHaveLength(1);
});

it("名单已导入后若删去一人，不能重试追加并沿用旧名单", async () => {
  const form = example("roster");
  const mock = install(form);
  mock.state.roster = roster();
  await expect(publishEvent({ ...form, roster: "木叶 学号 AB0021" }, action())).rejects.toThrow(
    "原名单",
  );
  expect(mock.calls.some((c) => c.path.endsWith("/publish") || c.path.endsWith("/import"))).toBe(
    false,
  );
});

it("导入只有部分成功，必须修正才能发布", async () => {
  const form = example("roster");
  const mock = install(form, (call) =>
    call.path.endsWith("/import")
      ? { added: 1, updated: 0, skipped: 0, issues: [{ row: 3, message: "手机号格式不对" }] }
      : undefined,
  );
  await expect(publishEvent(form, action())).rejects.toThrow("第 2 行");
  expect(mock.calls.some((c) => c.path.endsWith("/publish"))).toBe(false);
});
it("同名且手机号后四位相同，重新导入若多出一人，拒绝发布", async () => {
  const form = example("roster");
  const mock = install(form, (call) =>
    call.path.endsWith("/import") ? { added: 1, updated: 1, skipped: 0, issues: [] } : undefined,
  );
  mock.state.roster = roster();
  await expect(
    publishEvent({ ...form, roster: "木叶 学号 AB0021\n小星 13755550001" }, action()),
  ).rejects.toThrow("名单没有全部核对");
  expect(mock.calls.some((c) => c.path.endsWith("/publish"))).toBe(false);
});

it("另一页已发布不同内容，回到旧页也不能误当本次发布成功", async () => {
  const form = example("open");
  const mock = install(form);
  mock.state.event = { ...mock.state.event, status: "published", code: "MAP234" };
  await expect(publishEvent({ ...form, title: "另一场" }, action())).rejects.toThrow("上次已发布");
  expect(mock.calls.some((c) => c.path.endsWith("/publish"))).toBe(false);
});

it("审批问题被修改后不能照旧预览发布", async () => {
  const form = example("approval");
  const mock = install(form);
  mock.state.form = { event_id: eventId, version: 1, enabled: true, questions: [] };
  await expect(publishEvent(form, action())).rejects.toThrow("报名题有变化");
  expect(mock.calls.some((c) => c.method === "PUT" || c.path.endsWith("/publish"))).toBe(false);
});
