import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { ProfileFirstStep } from "@jiaoji/schema";
import { academic, casual, interviewEvents } from "./interview-events";
import { sample, createFact, everyone } from "./visibility-fixture";

let storage: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let room: ReturnType<typeof interviewEvents>;
beforeAll(async () => {
  storage = await createTestDb();
  db = storage.db as unknown as Db;
}, 60_000);
beforeEach(() => {
  room = interviewEvents(db);
});
afterAll(async () => storage?.pg.close());

const answers = { role: "社区制图志愿者", skills: ["制版", "套色"] };
const path = "registration?event_id=";
const load = async (event = academic, fields = answers) => {
  const { draft_version } = await room.draft(event);
  await room.read(path + event, "PUT", { user_id: room.user, draft_version, answers: fields });
  return room.draft(event);
};
const write = async (fields: Record<string, unknown>) => {
  const { draft_version } = await room.draft(academic);
  const response = await room.read("first-step?event_id=" + academic, "PUT", {
    draft_version,
    ...fields,
  });
  return ProfileFirstStep.parse(response);
};

it("报名只带本人本场的身份技能，保持未选材料，重复进入和跨场不会重复写", async () => {
  const view = await load();
  expect(view.owner_id).toBe(room.user);
  expect(view.pending).toHaveLength(3);
  const ids = view.profile.facts.map((fact) => fact.id);
  const step = await room.service.readFirstStep(room.user);
  expect(step.material_ids).toBeNull();
  expect(step.next).toBe("materials");
  expect(step.evidence.map((entry) => entry.registration).sort()).toEqual([
    "role",
    "skills",
    "skills",
  ]);
  for (const fact of view.profile.facts) {
    expect(fact.eventId).toBeNull();
    expect(fact.aiUse).not.toContain("build");
    expect(view.registration[fact.id]).toBe(fact.text === answers.role ? "role" : "skills");
  }
  const next = await load(casual);
  expect(next.draft_version).toBe(view.draft_version);
  expect(next.profile.facts.map((fact) => fact.id).sort()).toEqual(ids.sort());
});

it("本人编辑或去掉后不从原答案恢复。第二次带入仅增加新的技能", async () => {
  const view = await load();
  const role = view.profile.facts.find((fact) => fact.text === answers.role)!;
  const skill = view.profile.facts.find((fact) => fact.text === answers.skills[0])!;
  const dropped = view.profile.facts.find((fact) => fact.text === answers.skills[1])!;
  for (const [id, value] of [
    [role.id, "设计志愿者"],
    [skill.id, "地图制版"],
  ] as const) {
    await room.read("facts/" + id + "?event_id=" + academic, "PATCH", {
      text: value,
      data: { value },
    });
  }
  const step = await room.service.readFirstStep(room.user);
  expect(step.evidence.find((item) => item.id === skill.id)?.edited).toBe(true);
  await room.service.reject(room.user, [dropped.id]);
  const after = await load(casual, {
    role: "设计师",
    skills: [...answers.skills, "地图制版", "排印"],
  });
  expect(after.profile.facts.map((fact) => fact.text).sort()).toEqual(
    ["地图制版", "设计志愿者", "排印"].sort(),
  );
  expect(after.pending.map((fact) => fact.text)).toEqual(["排印"]);
  expect((await load()).draft_version).toBe(after.draft_version);
});

it("忽略自动提交前的旧草稿、错误账号、过期活动与未选场次，禁用多余答案和联系方式", async () => {
  const { draft_version } = await room.draft(academic);
  const body = { draft_version, user_id: room.user, answers };
  const check = async (partial: Record<string, unknown>, event = academic) =>
    (await room.send(event ? path + event : "registration", "PUT", { ...body, ...partial })).status;
  expect(await check({}, "")).toBe(422);
  expect(await check({ user_id: randomUUID() })).toBe(403);
  expect(await check({}, randomUUID())).toBe(403);
  for (const fields of [
    {},
    { ...answers, size: "XXL" },
    { role: "contact@example.test" },
    { skills: ["13300000000"] },
  ]) {
    expect(await check({ answers: fields })).toBe(422);
  }
  room.entries.get(casual)!.ended = true;
  expect(await check({}, casual)).toBe(403);
  expect((await room.draft(academic)).pending).toEqual([]);
  expect(await check({})).toBe(200);
  expect(await check({ answers: { role: "后来的身份" } })).toBe(409);
});

async function evidence() {
  const roster = sample(db);
  const viewer_id = roster.member();
  roster.members.add(room.user);
  roster.consented.add(room.user);
  await createFact(roster.service, viewer_id);
  await roster.service.publish(viewer_id);
  return async () =>
    JSON.stringify(
      await roster.api.matchEvidence({ event_id: everyone, viewer_id, ids: [room.user] }),
    );
}

it("报名项不进访谈工具，核对未发布也不进推荐，发布后推荐以本人允许的内容为准", async () => {
  const read = await evidence();
  const { user, service } = room;
  const { interest } = await write({ material_ids: [], interest: "散步" });
  await service.confirm(user, [interest!.id]);
  await service.publish(user);
  const view = await load();
  const intro = view.pending.find((row) => row.text === answers.role)!;
  const skill = view.pending.find((row) => row.text === "制版")!;
  const unsafe = await room.send("facts/" + intro.id + "?event_id=" + academic, "PATCH", {
    text: "www.example.test",
  });
  expect(unsafe.status).toBe(422);
  await service.userEdit(user, intro.id, { aiUse: ["build", "match_rank", "match_cite"] });
  const tools = async () =>
    JSON.stringify(
      await Promise.all([
        room.tool(academic, "profile_get_context"),
        room.tool(academic, "profile_get_draft"),
      ]),
    );
  expect(await tools()).not.toContain(answers.role);
  await service.confirm(user, [intro.id, skill.id]);
  await service.userEdit(user, skill.id, { audience: "owner", aiUse: [] });
  expect(await tools()).not.toContain(answers.role);
  await expect(service.factsDigest(user, [intro.id])).rejects.toThrow();
  expect(await read()).not.toContain(answers.role);
  await service.publish(user);
  const result = await read();
  expect(result).toContain(answers.role);
  expect(result).not.toContain("制版");
  expect(result).not.toContain("套色");
});

it("做过什么和负责哪部分分开续写，清空一项不影响另一项，改后需要重新确认", async () => {
  const first = await write({ material_ids: [], made: "完成一份步行地图" });
  expect(first.made).toMatchObject({ text: "完成一份步行地图", confirmed: false });
  const second = await write({ part: "我负责套色和试印" });
  expect(second.made?.id).toBe(first.made?.id);
  expect(second.part?.confirmed).toBe(false);
  await room.service.confirm(room.user, [second.made!.id, second.part!.id]);
  const reviewed = await room.service.readFirstStep(room.user);
  expect(reviewed.part?.confirmed).toBe(true);
  const changed = await write({ made: null, part: "我负责试印" });
  expect(changed.made).toBeNull();
  expect(changed.part).toMatchObject({ id: second.part!.id, text: "我负责试印", confirmed: false });
  expect((await room.draft(casual)).pending).toHaveLength(1);
});
