import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { ProposeInput } from "@jiaoji/schema";
import { afterAll, beforeAll, expect, it } from "vitest";
import { firstRoom, project } from "./first-step-fixture";

let storage: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  storage = await createTestDb();
  db = storage.db as unknown as Db;
}, 60000);
afterAll(async () => storage?.pg.close());

type Room = ReturnType<typeof firstRoom>;
function propose(room: Room, turn: number, spoken: string[], ...ops: unknown[]) {
  return room.service.propose(room.id, ProposeInput.parse({ ops }), {
    actor: "ai",
    turn,
    userTexts: async () => spoken,
  });
}
const fromProject = {
  op: "add",
  block: "experience",
  origin: "material",
  text: project.text,
  quote: project.text,
  value: { title: project.text },
  src: { kind: "file", materialId: project.id, page: 1 },
};
const statement = "我负责路线图的图例，配色由同学负责";
const cooperation = "我习惯先共画一条路线，再分工核对每个标注";
const said = (text: string) => ({
  op: "add",
  block: "experience",
  text,
  value: { title: text },
  origin: "said",
  quote: text,
});

async function addProject(room: Room) {
  const step = await room.save({
    material_ids: [project.id],
    display_name: "采青",
    interest: "街巷写生",
  });
  await room.service.confirm(room.id, [step.interest!.id]);
  const result = await propose(room, 1, [], fromProject);
  expect(result.rejected).toEqual([]);
  return result.applied[0]!.fact_id!;
}

async function assertCorrection(room: Room, fact: string) {
  const proof = (await room.read()).evidence.find((row) => row.id === fact);
  expect(proof).toMatchObject({
    origin: "said",
    source: { kind: "interview", turn: 3 },
    quote: statement,
    confirmed: true,
  });
  const { profile } = await room.service.view(room.id);
  expect(profile.facts.find((item) => item.id === fact)?.text).toBe(statement);
}

it("虚构作品到本人纠错，来源切换到当轮原话，重进仍可核对，旧发布不显示续写内容", async () => {
  const room = firstRoom(db);
  const { id, service } = room;
  const fact = await addProject(room);
  const shown = await service.publish(id, true);
  expect(JSON.stringify(shown.public_profile)).toContain(project.text);
  const updated = await propose(room, 3, [statement], { ...said(statement), op: "set", fact });
  expect(updated.applied[0]?.needs_confirm).toBeUndefined();
  await assertCorrection(room, fact);
  const previous = await service.published(id, true);
  expect(JSON.stringify(previous)).toContain(project.text);
  expect(JSON.stringify(previous)).not.toContain(statement);
  const next = await propose(room, 5, [cooperation, statement], {
    ...said(cooperation),
    block: "collaboration",
  });
  expect(next.applied[0]?.needs_confirm).toBe(true);
  const session = await service.context(id);
  expect(session.draft).toContainEqual(
    expect.objectContaining({ id: fact, text: statement, origin: "said" }),
  );
  const pending = next.applied[0]!.fact_id!;
  expect((await service.view(id)).pending.map((row) => row.id)).toContain(pending);
  await service.reject(id, [pending]);
  const removed = await service.view(id);
  expect(removed.profile.facts.some((row) => row.id === pending)).toBe(false);
  expect(removed.profile.layout.blocks.flatMap((node) => node.factIds)).not.toContain(pending);
  expect(JSON.stringify((await service.publish(id, true)).public_profile)).not.toContain(
    cooperation,
  );
});

it("模型不能代填本人编辑、其他消息或伪造轮数，以可信回合核对原话", async () => {
  const room = firstRoom(db);
  await room.save({ material_ids: [] });
  const sources = [
    { kind: "user_edit" },
    { kind: "interview", turn: 91 },
    { kind: "interview", messageId: randomUUID() },
  ];
  for (const src of sources) {
    const result = await propose(room, 7, [statement], { ...said(statement), src });
    expect(result.rejected[0]?.code).toBe("validation_failed");
  }
  const result = await propose(room, 7, [statement], said(statement));
  expect(result.rejected).toEqual([]);
  expect((await room.read()).evidence).toMatchObject([
    { origin: "said", source: { kind: "interview", turn: 7 } },
  ]);
});

it("纠错时无原话的改写保留为推断，不沿用此前文档的摘录、出处或确认状态", async () => {
  const room = firstRoom(db);
  const fact = await addProject(room);
  const title = "未经确认的临时归纳";
  await propose(room, 3, [statement], { op: "set", fact, text: title, value: { title } });
  const proof = (await room.read()).evidence.find((row) => row.id === fact);
  expect(proof).toMatchObject({
    origin: "inferred",
    source: { kind: "interview", turn: 3 },
    confirmed: false,
  });
  expect(proof?.quote).toBeUndefined();
  expect(JSON.stringify((await room.service.publish(room.id, true)).public_profile)).not.toContain(
    title,
  );
});

it("重复 set 和只改描述都不能替本人确认供给，失实材料也不能标为原话", async () => {
  const room = firstRoom(db);
  const title = "愿意协助画地图";
  const op = { ...said(title), block: "offers" };
  const added = await propose(room, 1, [title], op);
  const fact = added.applied[0]!.fact_id!;
  const original = await room.read();
  const unchanged = await propose(room, 3, [title], { ...op, op: "set", fact });
  expect(unchanged.applied[0]?.needs_confirm).toBe(true);
  expect((await room.read()).draft_version).toBe(original.draft_version);
  await room.service.confirm(room.id, [fact]);
  const text = "愿意协助画地图并负责印刷";
  const modified = await propose(room, 5, [text, title], {
    ...op,
    op: "set",
    fact,
    text,
    quote: text,
  });
  expect(modified.applied[0]?.needs_confirm).toBe(true);
  const fake = { ...said("愿意全天绘图"), block: "offers" };
  const inferred = await propose(room, 7, [text, title], fake);
  expect((await room.read()).evidence).toContainEqual(
    expect.objectContaining({
      id: inferred.applied[0]?.fact_id,
      origin: "inferred",
      confirmed: false,
    }),
  );
});

it("已核实的历史原话没有消息编号时，不错标成今天的访谈轮次", async () => {
  const room = firstRoom(db);
  await room.save({ material_ids: [] });
  await propose(room, 9, [cooperation, statement], said(statement));
  const [fact] = (await room.read()).evidence;
  expect(fact).toMatchObject({ origin: "said", quote: statement, confirmed: true });
  expect(fact?.source).toEqual({ kind: "interview" });
});

it("本人从选项卡换掉材料生成的封面后，出处跟随新选择，不能继续指向旧文件", async () => {
  const room = firstRoom(db);
  const { id, service } = room;
  await room.save({ material_ids: [project.id] });
  const added = await propose(room, 1, [], {
    ...fromProject,
    block: "cover",
    value: { headline: project.text },
  });
  const fact = added.applied[0]!.fact_id!;
  const label = "沿河写生";
  const title = "喜欢沿河写生的阿芦";
  const writes = { block: "cover", text: title, value: { headline: title } };
  const card = await service.addCard(id, "ask", { questions: [{ options: [{ label, writes }] }] });
  await service.pick(id, card.id, [label]);
  const evidence = (await room.read()).evidence.find((row) => row.id === fact);
  expect(evidence).toMatchObject({
    origin: "picked",
    source: { kind: "interview" },
    quote: "选了：" + label,
    confirmed: true,
  });
  expect(JSON.stringify((await service.view(id)).profile)).not.toContain(project.id);
});
