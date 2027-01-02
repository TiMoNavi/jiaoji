import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createTestDb } from "@jiaoji/db/testing";
import type { Db } from "@jiaoji/db";
import {
  ACTIVITY_INTERNAL,
  type ActivityCopyInput,
  ContestConfig,
  LotteryConfig,
  TasksConfig,
} from "@jiaoji/schema";
import { activities, activityActions } from "../src/db";
import { presetRows } from "../src/presets/definitions";
import { createActivityApi } from "../src/public";
import type { ActivitySignups } from "../src/service";
import { listRows } from "../src/service/store";
import {
  find,
  previousActivities,
  previousDate,
  previousMember,
  privateAnswer,
} from "./fixtures/copy-samples";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let api: ReturnType<typeof createActivityApi>;
const creators = new Map<string, string>();
const admins = new Map<string, string>();
const signups: ActivitySignups = {
  async standing({ event_id, user_id }) {
    if (creators.get(event_id) === user_id) {
      return { standing: { role: "organizer", participant: false, onsite: true } };
    }
    if (admins.get(event_id) === user_id) {
      return { standing: { role: "organizer", participant: true, onsite: true } };
    }
    return { standing: null };
  },
  async roster() {
    throw new Error("复制设置不应读取成员名单");
  },
};

beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
  api = createActivityApi(db, signups, async () => ({ sections: [], tables: [] }), {
    gates: async () => {
      throw Error("复制设置无需查询活动闸门");
    },
  });
}, 60000);
afterAll(async () => memory?.pg.close());

function pair(): ActivityCopyInput {
  const user_id = randomUUID();
  const source_event_id = randomUUID();
  const event_id = randomUUID();
  creators.set(source_event_id, user_id);
  creators.set(event_id, user_id);
  return { source_event_id, event_id, user_id };
}

async function prepared() {
  const input = pair();
  const previous = previousActivities(input.source_event_id);
  await db.insert(activities).values(previous);
  return { input, previous };
}

it("只在两场都由本人创建时复制，管理员不能代办", async () => {
  for (const target of ["source_event_id", "event_id"] as const) {
    const { input } = await prepared();
    const eventId = input[target];
    creators.delete(eventId);
    await expect(api.copyConfiguration(input)).rejects.toMatchObject({ code: "not_found" });
    admins.set(eventId, input.user_id);
    await expect(api.copyConfiguration(input)).rejects.toMatchObject({ code: "forbidden" });
    expect((await listRows(db, input.event_id)).length).toBe(0);
  }
});

it("只接受两个不同编号，空场复制不生成默认板块", async () => {
  const input = pair();
  expect(ACTIVITY_INTERNAL.copyConfiguration.retry).toBe(false);
  await expect(
    api.copyConfiguration({ ...input, event_id: input.source_event_id.toUpperCase() }),
  ).rejects.toMatchObject({ code: "validation_failed" });
  expect(await api.copyConfiguration(input)).toEqual({
    created: false,
    activities: [],
    issues: [],
  });
});

it("逐实例保留开关和连接，前置引用、同类板块和多场签到都重新编号", async () => {
  const { input, previous } = await prepared();
  const result = await api.copyConfiguration(input);
  expect(result.created).toBe(true);
  expect(result.activities).toHaveLength(previous.length);
  const lookup = new Map(previous.map((row, index) => [row.id, result.activities[index]!.id]));
  for (const [index, old] of previous.entries()) {
    const item = result.activities[index]!;
    expect(lookup.has(item.id)).toBe(false);
    const links = Object.fromEntries(
      Object.entries(old.links).map(([slot, id]) => [slot, lookup.get(id)]),
    );
    expect(item).toStrictEqual({
      id: item.id,
      kind: old.kind,
      title: old.title,
      open: old.open,
      configured: expect.any(Boolean),
      links,
    });
  }
  const gaps = result.issues.map((issue) => issue.field).sort();
  expect(gaps).toEqual(["item_id", "item_id", "items", "items", "judges"]);
  expect(result.activities.filter((item) => !item.configured).map((item) => item.title)).toEqual([
    "基础签到",
    "进阶日程",
    "进阶签到",
    "基础日程",
    find(previous, "contest").title,
  ]);
  const updated = await listRows(db, input.event_id);
  expect(updated.every((row) => row.version === 0)).toBe(true);
  for (const row of updated.filter((row) => row.kind === "schedule")) {
    expect(row.config).toEqual({ items: [] });
    expect(row.state).not.toHaveProperty("handouts");
  }
  for (const row of updated.filter((row) => row.kind === "checkin"))
    expect(row.config).toEqual({ item_id: null });
});

it("日程补好后仍须重选签到环节，非学术活动可以明确解除关联改为整场", async () => {
  const { input } = await prepared();
  const result = await api.copyConfiguration(input);
  const source = result.activities.find((item) => item.title === "基础日程")!;
  const checkin = result.activities.find((item) => item.title === "基础签到")!;
  const item = {
    id: randomUUID(),
    title: "新日程",
    starts_at: "2031-05-05T03:00:00Z",
    ends_at: null,
    track: "",
    location: "",
    speaker: "",
    description: "",
  };
  await db
    .update(activities)
    .set({ config: { items: [item] } })
    .where(eq(activities.id, source.id));
  // 复制不查名单。复制完成后的设置检查还会核对新场的评委资格。
  const roster = vi.spyOn(signups, "roster").mockImplementation(async ({ event_id }) => {
    expect(event_id).toBe(input.event_id);
    return { members: [] };
  });
  try {
    const issues = async (template_id: "custom" | "academic") =>
      (await api.presetStatus({ ...input, template_id })).issues.filter(
        (issue) => issue.activity_id === checkin.id,
      );
    expect((await issues("custom"))[0]?.message).toContain("整场");
    await db.update(activities).set({ links: {} }).where(eq(activities.id, checkin.id));
    expect(await issues("custom")).toEqual([]);
    expect(await issues("academic")).not.toEqual([]);
  } finally {
    roster.mockRestore();
  }
});

it("只保留板块规则，评分项、任务、奖项全部更换编号", async () => {
  const { input, previous } = await prepared();
  await api.copyConfiguration(input);
  const rows = await listRows(db, input.event_id);
  expect(find(rows, "team").config).toEqual({ max_size: 8, closes_at: null });
  expect(find(rows, "board").config).toEqual({ closes_at: null });
  const contest = ContestConfig.parse(find(rows, "contest").config);
  expect(contest).toEqual({
    judges: [],
    tracks: ["创新", "实用"],
    audience_votes: 2,
    closes_at: null,
    criteria: [{ id: expect.any(String), name: "可操作性", max: 8 }],
  });
  const tasks = TasksConfig.parse(find(rows, "tasks").config);
  expect(tasks).toEqual({
    closes_at: null,
    tasks: [
      { id: expect.any(String), title: "集章", description: "", verify: "code" },
      { id: expect.any(String), title: "做纸桥", description: "", verify: "organizer" },
    ],
  });
  const lottery = LotteryConfig.parse(find(rows, "lottery").config);
  expect(lottery).toEqual({
    min_tasks: 2,
    prizes: [{ id: expect.any(String), name: "蓝色纸船", count: 3 }],
  });
  const old = JSON.stringify(previous.map((row) => row.config));
  const ids = [...contest.criteria, ...tasks.tasks, ...lottery.prizes].map((entry) => entry.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids.some((id) => old.includes(id))).toBe(false);
});

it("不复制原场的私人输入、附件、人员、结果和动作", async () => {
  const { input, previous } = await prepared();
  await db.insert(activityActions).values({
    activityId: previous[0]!.id,
    actorId: previousMember,
    requestId: randomUUID(),
    action: "mark",
    input: { note: privateAnswer },
  });
  await api.copyConfiguration(input);
  const rows = await listRows(db, input.event_id);
  const forbidden = [
    previousDate,
    previousMember,
    privateAnswer,
    "uploaded_file",
    "旧场地",
    "虚构讲者",
    "旧会场",
    "example.invalid",
    "old_data",
  ];
  expect(forbidden.some((marker) => JSON.stringify(rows).includes(marker))).toBe(false);
  const actions = await db
    .select({ id: activityActions.id })
    .from(activityActions)
    .where(
      inArray(
        activityActions.activityId,
        rows.map((row) => row.id),
      ),
    );
  expect(actions).toHaveLength(0);
});

it("现场凭据重新生成，原场状态保留", async () => {
  const { input, previous } = await prepared();
  await api.copyConfiguration(input);
  const rows = await listRows(db, input.event_id);
  for (const [index, row] of rows.entries()) {
    if (row.kind !== "checkin" && row.kind !== "tasks") continue;
    const old = previous[index]!.state as { secret: string };
    const current = row.state as { secret: string };
    expect(Boolean(current.secret) && current.secret !== old.secret).toBe(true);
  }
  const oldRows = await listRows(db, input.source_event_id);
  expect(oldRows.every((row) => row.version === 5)).toBe(true);
  expect(JSON.stringify(oldRows).includes(privateAnswer)).toBe(true);
});

it("标签中的联系方式、链接、邀请凭据与会场提示改回通用名称", async () => {
  const input = pair();
  const old = previousActivities(input.source_event_id);
  const sensitive = [
    "test@example.invalid",
    "https://example.invalid",
    "邀请码 2H4KMN",
    "讲者：潮声",
    "旧会场三楼",
    "2029-02-12",
  ];
  sensitive.forEach((label, index) => {
    old[index]!.title = label;
  });
  const config = ContestConfig.parse(find(old, "contest").config);
  config.criteria[0]!.name = "口令 2H4KMN";
  config.tracks = ["密码：虚构样例", "2H4KMN", "Canvas"];
  find(old, "contest").config = config;
  await db.insert(activities).values(old);
  await api.copyConfiguration(input);
  const copied = await listRows(db, input.event_id);
  const text = JSON.stringify(copied.map(({ config, title }) => ({ config, title })));
  expect([...sensitive, "2H4KMN", "虚构样例"].some((marker) => text.includes(marker))).toBe(false);
  expect(text).toContain("Canvas");
});

it("并发重试只落一份，主办方后来的编辑保持原样", async () => {
  const { input, previous } = await prepared();
  const pair = await Promise.all([
    api.copyConfiguration(input),
    api.copyConfiguration({ ...input, event_id: input.event_id.toUpperCase() }),
  ]);
  expect(pair.filter((result) => result.created)).toHaveLength(1);
  expect(pair[0]!.activities).toEqual(pair[1]!.activities);
  const id = pair[0]!.activities[0]!.id;
  await db.update(activities).set({ title: "新版标题" }).where(eq(activities.id, id));
  const retry = await api.copyConfiguration(input);
  expect(retry.created).toBe(false);
  expect(retry.activities[0]).toMatchObject({ id, title: "新版标题" });
  expect(retry.activities).toHaveLength(previous.length);
});

it("新场已有其他内容时不覆盖、不增补", async () => {
  const { input } = await prepared();
  const [manual] = presetRows(input.event_id, "forum");
  await db.insert(activities).values(manual!);
  const result = await api.copyConfiguration(input);
  expect(result.created).toBe(false);
  expect(result.activities.map((item) => item.id)).toEqual([manual!.id]);
});

it("旧场错误连接不会写入一半，修好后可重试", async () => {
  const input = pair();
  const old = previousActivities(input.source_event_id);
  const board = find(old, "board");
  board.links = { teams: randomUUID() };
  await db.insert(activities).values(old);
  await expect(api.copyConfiguration(input)).rejects.toMatchObject({ code: "validation_failed" });
  expect((await listRows(db, input.event_id)).length).toBe(0);
  await db
    .update(activities)
    .set({ links: { teams: find(old, "team").id } })
    .where(eq(activities.id, board.id));
  expect((await api.copyConfiguration(input)).created).toBe(true);
});

it("身份服务失败不会写入目标活动", async () => {
  const { input } = await prepared();
  const check = vi.spyOn(signups, "standing").mockRejectedValueOnce(new Error("报名服务忙"));
  try {
    await expect(api.copyConfiguration(input)).rejects.toThrow("报名服务忙");
  } finally {
    check.mockRestore();
  }
  expect((await listRows(db, input.event_id)).length).toBe(0);
});

it("原场分场签到缺少日程连接时拒绝复制，不能悄悄变成整场签到", async () => {
  const input = pair();
  const previous = previousActivities(input.source_event_id);
  find(previous, "checkin").links = {};
  await db.insert(activities).values(previous);
  await expect(api.copyConfiguration(input)).rejects.toMatchObject({ code: "validation_failed" });
  expect((await listRows(db, input.event_id)).length).toBe(0);
});
