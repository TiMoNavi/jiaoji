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

it("介绍只准提供草稿，模型不能追加代发、确认、交换或改用发布工具", async () => {
  const { call, run, binding } = paperWorkshop();
  const draft = { id: randomUUID(), note: "一起搭纸桥吗？" };
  for (const field of ["send", "confirm", "exchange"]) {
    await expect(
      call("match.introduce", binding, { ...draft, [field]: true }),
    ).resolves.toMatchObject(blocked);
  }
  await expect(call("profile.propose")).rejects.toMatchObject({ code: "not_found" });
  expect(run).not.toHaveBeenCalled();
  run.mockResolvedValueOnce({ draft_id: randomUUID(), note: draft.note, status: "draft" });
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
  const draft = { id: randomUUID(), note: "一起搭桥吗？" };
  run.mockResolvedValueOnce({ draft_id: randomUUID(), note: draft.note, status: "sent" });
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
