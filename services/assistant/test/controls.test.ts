import { randomUUID } from "node:crypto";
import { ACTIVITY_INTERNAL } from "@jiaoji/schema";
import { expect, it } from "vitest";
import { paperWorkshop } from "./fixtures";

it("助手只查询本场已开启的板块类型，不取得板块配置或名单", () => {
  const event_id = randomUUID();
  expect(ACTIVITY_INTERNAL.enabledKinds.input.parse({ event_id })).toEqual({ event_id });
  const result = ACTIVITY_INTERNAL.enabledKinds.output.parse({
    kinds: ["team", "schedule"],
    private_note: "虚构活动内部资料",
  });
  expect(result).toEqual({ kinds: ["team", "schedule"] });
  expect(ACTIVITY_INTERNAL.enabledKinds.output.safeParse({ kinds: ["unknown"] }).success).toBe(
    false,
  );
});

const blocked = { denied: expect.any(String), output: null, directives: [] };
const disabled = { enabled: false, instructions: "", skill: null, tools: [] };

it("共享查询只读仍然开放且主权限已勾选的来源，不能由调用人补上被关闭的来源", async () => {
  const { state, close, resolve, call, run, service } = paperWorkshop();
  state.kinds = ["contest", "board", "team"];
  close();
  const config = state.settings[0]!;
  config.enabled = true;
  config.capabilities = ["people.find", "people.activity", "activity.contest", "activity.mine"];
  const assistant = await resolve();
  expect(assistant.tools).toContain("activity.person");
  expect(assistant.tools).not.toContain("activity.mine");
  const view = await service.list(state.organizer, state.eventId);
  const mine = view.capabilities.find((item) => item.name === "activity.mine");
  expect(mine?.requiresAny?.sort()).toEqual(["activity.projects", "activity.teams"]);
  expect(mine).not.toHaveProperty("tools");
  expect(mine).not.toHaveProperty("sources");
  const input = { id: randomUUID() };
  await expect(call("activity.person", assistant, input)).resolves.toMatchObject({ denied: null });
  expect(run.mock.calls[0]?.[0].activitySources).toEqual(["contest"]);
  config.capabilities.push("activity.projects");
  config.version++;
  await expect(call("activity.person", assistant, input)).resolves.toMatchObject(blocked);
  const fresh = await resolve();
  await expect(call("activity.mine", fresh)).resolves.toMatchObject({ denied: null });
  expect(run.mock.calls[1]?.[0].activitySources).toEqual(["board"]);
  Object.assign(state.owner, { activitySources: ["team"] });
  await expect(call("activity.person", fresh, input)).resolves.toMatchObject(blocked);
  expect(run).toHaveBeenCalledTimes(2);
});

it("管理者读取和重新读取时只标记已开板块和已部署工具可用", async () => {
  const { service, state, activities } = paperWorkshop();
  state.kinds = ["team", "tasks"];
  const options = async () => (await service.list(state.organizer, state.eventId)).capabilities;
  const names = async () =>
    (await options()).filter((item) => item.available).map((item) => item.name);
  expect(await names()).toEqual([
    "event.info",
    "event.organizer",
    "activity.teams",
    "activity.games",
    "activity.mine",
    "people.activity",
    "people.find",
    "people.view",
    "people.introduce",
  ]);
  state.kinds = ["schedule"];
  state.missing = ["match.feedback"];
  expect(await names()).toEqual([
    "event.info",
    "event.organizer",
    "activity.schedule",
    "activity.mine",
    "people.view",
    "people.introduce",
  ]);
  expect(activities.enabledKinds).toHaveBeenCalledWith({ event_id: state.eventId });
});

it("板块关闭或提供方未部署时，列表、新会话与旧工具授权一致", async () => {
  const { state, resolve, run, call } = paperWorkshop();
  const old = await resolve();
  expect(old.tools).toContain("activity.schedule");
  state.kinds = [];
  state.missing = ["match.feedback"];
  const fresh = await resolve();
  expect(fresh.tools).not.toContain("activity.schedule");
  expect(fresh.tools).not.toContain("match.find");
  await expect(call("activity.schedule", old)).resolves.toMatchObject(blocked);
  await expect(call("match.find", fresh)).resolves.toMatchObject(blocked);
  expect(run).not.toHaveBeenCalled();
});

it("关闭后不再下发名称说明、卡片或工具，旧的默认授权不能复用", async () => {
  const { resolve, call, run, close } = paperWorkshop();
  const old = await resolve();
  close();
  const fresh = await resolve();
  expect(fresh).toMatchObject(disabled);
  expect(fresh.name).not.toContain("纸桥工坊");
  await expect(call("match.event_info", old)).resolves.toMatchObject(blocked);
  await expect(call("match.event_info", fresh)).resolves.toMatchObject(blocked);
  expect(run).not.toHaveBeenCalled();
});

it("没有具体活动的旧授权不会落到后来加入的活动上", async () => {
  const { binding, call, run, resolve, state } = paperWorkshop();
  await expect(call("match.find", { ...binding, event_id: null })).resolves.toMatchObject(blocked);
  state.matched = null;
  state.current = null;
  await expect(resolve()).resolves.toMatchObject(disabled);
  expect(run).not.toHaveBeenCalled();
});

it("退出或被移出后不能继续调工具或取得主办方写给本场的说明", async () => {
  const { state, resolve, call, run } = paperWorkshop();
  const old = await resolve();
  state.role = null;
  await expect(resolve()).resolves.toMatchObject({ ...disabled, reviewable: false });
  await expect(call("match.browse", old)).resolves.toMatchObject(blocked);
  expect(run).not.toHaveBeenCalled();
});

it("活动结束后仍在场的人只能复看，不再开始新对话或介绍", async () => {
  const { state, resolve, call, run } = paperWorkshop();
  const old = await resolve();
  state.current = null;
  await expect(resolve()).resolves.toMatchObject({ ...disabled, reviewable: true });
  await expect(
    call("match.introduce", old, { id: randomUUID(), note: "想交流纸桥结构" }),
  ).resolves.toMatchObject(blocked);
  expect(run).not.toHaveBeenCalled();
});

it("撤回发布时找人入口及旧授权失效，一般活动提问仍可用且没有找人工具", async () => {
  const { state, resolve, call, run, profiles } = paperWorkshop();
  const old = await resolve();
  expect(old.enabled).toBe(true);
  state.published = false;
  await expect(resolve()).resolves.toMatchObject({ ...disabled, reviewable: false });
  await expect(call("match.find", old)).resolves.toMatchObject(blocked);
  const lookups = profiles.publishedUserIds.mock.calls.length;
  const activity = await resolve("activity");
  expect(activity.enabled).toBe(true);
  expect(activity.tools).not.toContain("match.find");
  expect(activity.tools).not.toContain("ui.open_person");
  expect(activity.tools).not.toContain("activity.person");
  await expect(call("activity.schedule", activity)).resolves.toMatchObject({ denied: null });
  await expect(call("match.find", activity)).resolves.toMatchObject(blocked);
  expect(profiles.publishedUserIds).toHaveBeenCalledTimes(lookups);
  expect(run).toHaveBeenCalledTimes(1);
});

it("取得工具清单期间关闭助手，提供方不再执行", async () => {
  const { tools, close, call, run } = paperWorkshop();
  const provided = await tools();
  tools.mockImplementationOnce(async () => {
    close();
    return provided;
  });
  await expect(call("match.find")).resolves.toMatchObject(blocked);
  expect(run).not.toHaveBeenCalled();
});

it("工具执行期间撤销权限，返回的卡片和正文都不发给模型", async () => {
  const { run, call, state, record } = paperWorkshop();
  run.mockImplementationOnce(async (_owner, _input, ctx) => {
    state.role = null;
    await ctx!.emitUi({ tool: "ui.show_people", args: { people: [] } });
    return { name: "纸桥工坊" };
  });
  await expect(call("match.find")).resolves.toMatchObject(blocked);
  expect(record).toHaveBeenCalledWith(expect.objectContaining({ outcome: "denied" }));
  expect(JSON.stringify(record.mock.calls)).not.toContain("纸桥工坊");
});

it("主对话只准打开申请窗，模型不能提交草稿、代发、确认、交换或改用发布工具", async () => {
  const { call, run, binding } = paperWorkshop();
  const draft = { id: randomUUID() };
  for (const field of ["send", "confirm", "exchange", "note"]) {
    await expect(
      call("match.introduce", binding, {
        ...draft,
        [field]: field === "note" ? "一起搭纸桥吗？" : true,
      }),
    ).resolves.toMatchObject(blocked);
  }
  await expect(call("profile.propose")).rejects.toMatchObject({ code: "not_found" });
  expect(run).not.toHaveBeenCalled();
  run.mockImplementationOnce(async (_owner, _input, ctx) => {
    const person = {
      id: draft.id,
      name: "乔木",
      recommendation_id: randomUUID(),
      tags: [],
      tagline: "",
    };
    await ctx!.emitUi({ tool: "ui.open_person", args: { person, application: true } });
    return { status: "opened" };
  });
  await expect(call("match.introduce", binding, draft)).resolves.toMatchObject({ denied: null });
  expect(run).toHaveBeenCalledTimes(1);
});

it("不能强行勾选未开启的板块，保存期间降为普通成员也不得写入", async () => {
  const { state, service, tools, record } = paperWorkshop();
  state.role = "organizer";
  state.kinds = [];
  const input = {
    name: "工坊问答",
    instructions: "",
    version: 0,
    enabled: true,
    capabilities: ["activity.teams"],
  };
  const save = () => service.save(state.owner.userId, state.eventId, "people", input);
  await expect(save()).rejects.toMatchObject({ code: "validation_failed" });
  state.kinds = ["team"];
  const provided = await tools();
  tools.mockImplementationOnce(async () => {
    state.role = "member";
    return provided;
  });
  await expect(save()).rejects.toMatchObject({ code: "forbidden" });
  expect(record).not.toHaveBeenCalled();
});

it("工具的卡片和草稿结果也不能越过本次授权", async () => {
  const { call, run, binding } = paperWorkshop();
  run.mockImplementationOnce(async (_owner, _input, ctx) => {
    await ctx!.emitUi({ tool: "ui.open_contact_settings", args: {} });
    return { ok: true };
  });
  await expect(call("match.find")).resolves.toMatchObject(blocked);
  const draft = { id: randomUUID() };
  run.mockResolvedValueOnce({ draft_id: randomUUID(), note: "一起搭桥吗？", status: "sent" });
  await expect(call("match.introduce", binding, draft)).resolves.toMatchObject(blocked);
});

it("画像发布状态暂不可用时停止找人，活动查询仍可用", async () => {
  const { call, profiles, resolve, run } = paperWorkshop();
  profiles.publishedUserIds.mockRejectedValue(new Error("模拟查询暂不可用"));
  await expect(resolve()).rejects.toThrow("模拟查询暂不可用");
  await expect(call("match.find")).rejects.toThrow("模拟查询暂不可用");
  expect(run).not.toHaveBeenCalled();
  const ordinary = await resolve("activity");
  await expect(call("match.event_info", ordinary)).resolves.toMatchObject({ denied: null });
});

it("同一个活动助手既能查日程又能找人，没发布时只保留活动能力", async () => {
  const { resolve, state, call, run } = paperWorkshop();
  const assistant = await resolve();
  expect(assistant.name).toBe("活动助手");
  expect(assistant.tools).toEqual(
    expect.arrayContaining(["activity.schedule", "match.find", "ui.show_skills"]),
  );
  await expect(call("activity.schedule", assistant)).resolves.toMatchObject({ denied: null });
  await expect(call("match.find", assistant)).resolves.toMatchObject({ denied: null });
  state.published = false;
  const limited = await resolve("activity");
  expect(limited.name).toBe("活动助手");
  await expect(call("activity.schedule", limited)).resolves.toMatchObject({ denied: null });
  await expect(call("ui.show_skills", limited, { kind: "event" })).resolves.toMatchObject(blocked);
  expect(run).toHaveBeenCalledTimes(3);
});

it("图表只接受原会话引用，不能把统计数字、原话或其他场次塞进结果", async () => {
  const { state, resolve, call, run } = paperWorkshop();
  const assistant = await resolve();
  const read = () => call("ui.show_skills", assistant, { kind: "event" });
  const args = {
    kind: "event" as const,
    event_id: state.eventId,
    conversation_id: state.owner.conversationId,
  };
  run.mockImplementation(async (_owner, _input, ctx) => {
    const directive_id = await ctx!.emitUi({ tool: "ui.show_skills", args });
    return { directive_id, delivered: true };
  });
  await expect(read()).resolves.toMatchObject({ denied: null });
  await expect(
    call("ui.show_skills", assistant, { kind: "event", count: 1 }),
  ).resolves.toMatchObject(blocked);
  args.conversation_id = randomUUID();
  await expect(read()).resolves.toMatchObject(blocked);
  expect(run).toHaveBeenCalledTimes(2);
});

it("普通详情不能夹带申请或过去的对话草稿，申请也不能打开别人的窗口", async () => {
  const { call, run, binding } = paperWorkshop();
  const person = {
    id: randomUUID(),
    name: "乔木",
    recommendation_id: randomUUID(),
    tags: [],
    tagline: "",
  };
  run.mockImplementation(async (_owner, _input, ctx) => {
    await ctx!.emitUi({ tool: "ui.open_person", args: { person, application: true } });
    return { status: "opened" };
  });
  await expect(call("ui.open_person", binding, { id: person.id })).resolves.toMatchObject(blocked);
  await expect(call("match.introduce", binding, { id: randomUUID() })).resolves.toMatchObject(
    blocked,
  );
  run.mockImplementationOnce(async (_owner, _input, ctx) => {
    const intro_draft = { draft_id: randomUUID(), note: "不能从旧会话恢复" };
    await ctx!.emitUi({ tool: "ui.open_person", args: { person, application: true, intro_draft } });
    return { status: "opened" };
  });
  await expect(call("match.introduce", binding, { id: person.id })).resolves.toMatchObject(blocked);
});
