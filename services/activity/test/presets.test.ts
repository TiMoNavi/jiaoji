import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createTestDb } from "@jiaoji/db/testing";
import type { Db } from "@jiaoji/db";
import {
  ACTIVITY_INTERNAL,
  CompetitionEntry,
  initialBoards,
  startingTemplates,
  ActivityPresetStatus,
  type ActivityKind,
  type ActivityPresetInput,
  type EventTemplateId,
  type UpdateActivity,
} from "@jiaoji/schema";
import { createActivityApi } from "../src/public";
import { MODULES } from "../src/registry";
import { createActivityService, type ActivitySignups } from "../src/service";
import { listRows } from "../src/service/store";
import { samples, session } from "./fixtures/preset-samples";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let api: ReturnType<typeof createActivityApi>;
let service: ReturnType<typeof createActivityService>;
const member = randomUUID();
const owners = new Map<string, string>();
const signups: ActivitySignups = {
  async standing({ event_id, user_id }) {
    const role = owners.get(event_id.toLowerCase()) === user_id ? "organizer" : "member";
    if (role === "member" && user_id !== member) return { standing: null };
    return { standing: { role, participant: role === "member", onsite: false } };
  },
  async roster() {
    return { members: [{ id: member, role: "member" }] };
  },
};

beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
  service = createActivityService(
    db,
    () => new Date(),
    async () => new Map(),
    signups,
    {
      gates: async () => ({ events: [] }),
    },
  );
  api = createActivityApi(db, signups, service.report, { gates: async () => ({ events: [] }) });
}, 60000);
afterAll(async () => memory?.pg.close());

function draft(template_id: EventTemplateId): ActivityPresetInput {
  const event_id = randomUUID();
  const user_id = randomUUID();
  owners.set(event_id, user_id);
  return { event_id, user_id, template_id };
}

function block(status: ActivityPresetStatus, kind: ActivityKind) {
  return status.activities.find((item) => item.kind === kind)!;
}

function edit(
  input: ActivityPresetInput,
  status: ActivityPresetStatus,
  kind: ActivityKind,
  patch: Partial<UpdateActivity>,
) {
  return service.update(input.user_id, input.event_id, block(status, kind).id, {
    version: 0,
    ...patch,
  });
}

it.each(samples)("$event 的板块、接入关系、缺配置提示和重试", async (sample) => {
  const input = draft(sample.template);
  const status = await api.applyPreset(input);
  expect(status.created).toBe(sample.kinds.length > 0);
  expect(status.activities.map((a) => a.kind)).toEqual(sample.kinds);
  expect(status.activities.every((a) => a.open && a.title)).toBe(true);
  for (const item of status.activities) {
    const links = Object.fromEntries(
      Object.entries(item.links).map(([slot, id]) => [
        slot,
        status.activities.find((source) => source.id === id)?.kind,
      ]),
    );
    expect(links).toStrictEqual(sample.links[item.kind] ?? {});
    expect(Object.keys(item).sort()).toEqual([
      "configured",
      "id",
      "kind",
      "links",
      "open",
      "title",
    ]);
    expect(item.configured).toBe(
      !sample.missing.some((field) => field.startsWith(item.kind + ".")),
    );
  }
  const gaps = status.issues.map(({ kind, field, message, activity_id }) => {
    expect(message).toContain("关闭");
    expect(activity_id).toBe(block(status, kind).id);
    return kind + "." + field;
  });
  expect(gaps).toEqual(sample.missing);
  expect(ActivityPresetStatus.safeParse(status).success).toBe(true);
  const unchanged = { ...status, created: false };
  expect(await api.presetStatus(input)).toEqual(unchanged);
  expect(await api.applyPreset(input)).toEqual(unchanged);
});

it.each(CompetitionEntry.options)("每份支持参赛选择的模板都能按 %s 生成有效板块配置", (entry) => {
  for (const template of startingTemplates.filter((item) => item.creation?.competition)) {
    for (const step of initialBoards(template, entry)) {
      const module = MODULES[step.kind];
      const config = { ...module.defaultConfig(), ...step.config };
      const parsed = module.config.parse(config);
      expect(parsed).toMatchObject(step.config ?? {});
    }
  }
});

it("只读查询不建板块，写操作由调用方控制重试", async () => {
  expect(ACTIVITY_INTERNAL.applyPreset.retry).toBe(false);
  expect(ACTIVITY_INTERNAL.presetStatus.retry).toBe(true);
  const input = draft("hackathon");
  expect(await api.presetStatus(input)).toEqual({ created: false, activities: [], issues: [] });
  expect((await listRows(db, input.event_id)).length).toBe(0);
  expect(
    ACTIVITY_INTERNAL.applyPreset.input.safeParse({ ...input, template_id: "unknown" }).success,
  ).toBe(false);
});

it("同场并发只建一次，另一场的编号和接线独立", async () => {
  const input = draft("hackathon");
  const pair = await Promise.all([
    api.applyPreset(input),
    api.applyPreset({ ...input, event_id: input.event_id.toUpperCase() }),
  ]);
  expect(pair.filter((value) => value.created)).toHaveLength(1);
  expect(pair[0]!.activities).toEqual(pair[1]!.activities);
  const next = await api.applyPreset(draft("hackathon"));
  const ids = new Set([...pair[0]!.activities, ...next.activities].map((item) => item.id));
  expect(ids.size).toBe(10);
  expect(block(next, "contest").links.entries).toBe(block(next, "board").id);
});

it("已手工创建或编辑过的内容不增补、不改名、不开回", async () => {
  const input = draft("casual");
  const board = await service.create(input.user_id, input.event_id, {
    kind: "board",
    title: "个人展台",
  });
  await service.update(input.user_id, input.event_id, board.id, { version: 0, open: false });
  const result = await api.applyPreset(input);
  expect(result.created).toBe(false);
  expect(result.activities).toEqual([
    { id: board.id, title: "个人展台", kind: "board", open: false, configured: true, links: {} },
  ]);
  const [current] = await listRows(db, input.event_id);
  expect(current?.version).toBe(1);
});

it("非本场管理者不能查看或套用，身份查询失败后可以再试", async () => {
  const input = draft("forum");
  for (const call of [api.applyPreset, api.presetStatus]) {
    await expect(call({ ...input, user_id: member })).rejects.toMatchObject({ code: "forbidden" });
    await expect(call({ ...input, user_id: draft("forum").user_id })).rejects.toMatchObject({
      code: "not_found",
    });
  }
  const failure = vi.spyOn(signups, "standing").mockRejectedValueOnce(new Error("报名服务忙"));
  try {
    await expect(api.applyPreset(input)).rejects.toThrow("报名服务忙");
  } finally {
    failure.mockRestore();
  }
  expect((await listRows(db, input.event_id)).length).toBe(0);
  expect((await api.applyPreset(input)).created).toBe(true);
});

it("默认设置有错时不留下半场，修正后重试只生成一套", async () => {
  const input = draft("hackathon");
  const invalid = vi.spyOn(MODULES.contest, "defaultConfig").mockReturnValueOnce({});
  try {
    await expect(api.applyPreset(input)).rejects.toMatchObject({ code: "validation_failed" });
  } finally {
    invalid.mockRestore();
  }
  expect((await listRows(db, input.event_id)).length).toBe(0);
  expect((await api.applyPreset(input)).activities).toHaveLength(5);
});

it("没有预填日程或评委，补日程、关比赛后不再提示", async () => {
  const input = draft("hackathon");
  const status = await api.applyPreset(input);
  const rows = await listRows(db, input.event_id);
  expect(rows.find((row) => row.kind === "schedule")?.config).toEqual({ items: [] });
  expect(rows.find((row) => row.kind === "contest")?.config).toMatchObject({
    judges: [],
    criteria: [{ name: "总分", max: 10 }],
    audience_votes: 3,
  });
  await edit(input, status, "schedule", { config: { items: [session("路演")] } });
  await edit(input, status, "contest", { open: false });
  expect((await api.presetStatus(input)).issues).toEqual([]);
});

it("学术会议每个签到都要选不同的环节，关闭日程后须处理已接入的签到", async () => {
  const input = draft("academic");
  const status = await api.applyPreset(input);
  const first = session("潮汐");
  const second = session("云图");
  await edit(input, status, "schedule", { config: { items: [first, second] } });
  expect((await api.presetStatus(input)).issues.map((issue) => issue.field)).toEqual(["item_id"]);
  await edit(input, status, "checkin", { config: { item_id: first.id } });
  const extra = await service.create(input.user_id, input.event_id, {
    kind: "checkin",
    links: block(status, "checkin").links,
    config: { item_id: first.id },
  });
  const duplicate = await api.presetStatus(input);
  expect(duplicate.issues.some((issue) => issue.field === "item_id")).toBe(true);
  await service.update(input.user_id, input.event_id, extra.id, {
    version: 0,
    config: { item_id: second.id },
  });
  expect((await api.presetStatus(input)).issues).toEqual([]);
  await edit(input, status, "schedule", { version: 1, open: false });
  expect((await api.presetStatus(input)).issues.map((issue) => issue.field)).toEqual([
    "links",
    "links",
  ]);
});

it("项目可改成个人提交，比赛不能引用已关闭的看板或取消接入", async () => {
  const input = draft("hackathon");
  const status = await api.applyPreset(input);
  await edit(input, status, "team", { open: false });
  const broken = async () =>
    (await api.presetStatus(input)).issues
      .filter((issue) => issue.field === "links")
      .map((issue) => issue.kind);
  expect(await broken()).toEqual(["board"]);
  await edit(input, status, "board", { links: {} });
  expect(await broken()).toEqual([]);
  await edit(input, status, "board", { version: 1, open: false });
  expect(await broken()).toEqual(["contest"]);
  await edit(input, status, "contest", { links: {} });
  expect(await broken()).toEqual(["contest"]);
});

async function enableLottery(input: ActivityPresetInput) {
  const initial = await api.applyPreset(input);
  const attendees = block(initial, "checkin").id;
  const tasks = await service.create(input.user_id, input.event_id, { kind: "tasks" });
  const links = { attendees, completions: tasks.id };
  await service.create(input.user_id, input.event_id, { kind: "lottery", links });
  const status = await api.presetStatus(input);
  expect(block(status, "lottery").links).toEqual(links);
  expect(status.issues.map(({ kind, field }) => kind + "." + field)).toEqual([
    "tasks.tasks",
    "lottery.prizes",
  ]);
  expect(await api.applyPreset(input)).toEqual(status);
  return status;
}

it("休闲局可另开打卡和抽奖，抽奖按任务核对门槛，也可解除限制或关闭空板块", async () => {
  const input = draft("casual");
  const status = await enableLottery(input);
  const rows = await listRows(db, input.event_id);
  expect(rows.find((row) => row.kind === "tasks")?.config).toMatchObject({ tasks: [] });
  expect(rows.find((row) => row.kind === "lottery")?.config).toEqual({ prizes: [], min_tasks: 1 });
  const task = { id: randomUUID(), title: "纸桥留影", verify: "self", description: "" };
  await edit(input, status, "tasks", { config: { tasks: [task], closes_at: null } });
  const prize = { id: randomUUID(), name: "纸船", count: 1 };
  await edit(input, status, "lottery", { config: { prizes: [prize], min_tasks: 2 } });
  expect((await api.presetStatus(input)).issues.map((issue) => issue.field)).toEqual(["min_tasks"]);
  await edit(input, status, "tasks", { version: 1, open: false });
  const closed = await api.presetStatus(input);
  expect(block(closed, "lottery").configured).toBe(false);
  expect(closed.issues.map((issue) => issue.field)).toEqual(["min_tasks", "links"]);
  expect(closed.issues[1]?.message).toContain("打卡任务");
  await edit(input, status, "lottery", {
    version: 1,
    links: { attendees: block(status, "checkin").id },
  });
  expect((await api.presetStatus(input)).issues).toEqual([]);
});

it("重试不重开另一套模板，也不改主办方的环节和参会人的收藏", async () => {
  const input = draft("forum");
  const status = await api.applyPreset(input);
  const item = session("湖面观测分享");
  const id = block(status, "schedule").id;
  await edit(input, status, "schedule", { title: "交流安排", config: { items: [item] } });
  await service.act(member, input.event_id, id, {
    request_id: randomUUID(),
    action: "favorite",
    input: { item_id: item.id, on: true },
  });
  const retry = await api.applyPreset({ ...input, template_id: "casual" });
  expect(retry.created).toBe(false);
  expect(retry.activities.map((item) => item.kind)).toEqual(["schedule", "checkin"]);
  expect(block(retry, "schedule")).toMatchObject({ id, title: "交流安排" });
  expect(JSON.stringify(retry)).not.toContain(member);
  const view = await service.list(member, input.event_id);
  expect(view.items.find((row) => row.id === id)).toMatchObject({
    version: 1,
    config: { items: [item] },
    data: { favorites: [item.id] },
  });
});
