import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { afterAll, beforeAll, expect, it } from "vitest";
import { supports } from "../src/evidence/constraints";
import { guarded } from "./fixtures/authorized-dialogue";
import { fact, needs } from "./fixtures/evidence-input";
import { happening, scenes, query } from "./fixtures/match-context";

let database: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  database = await createTestDb();
  db = database.db as unknown as Db;
}, 60_000);
afterAll(async () => {
  await database.pg.close();
});

function group(phase: number) {
  const { s, data, match, owner, journal } = guarded(db);
  s.event = { ...happening(scenes[phase]!), id: s.eventId };
  s.needs.clear();
  s.people.splice(1);
  s.members.splice(1);
  const evidence = [
    fact("排查过室内导览的定位漂移，修复了断连故障"),
    fact("本场作品《廊桥导览》的作者，演示了路线计算"),
    fact("愿意加入导览小队和队友分工协作", "offer"),
  ];
  const cards = evidence.map((row) => {
    const id = randomUUID();
    s.members.push({ id, admission_id: randomUUID(), role: "member" });
    s.people.push({ user_id: id, pub_no: 1, rank: [row], cite: [row] });
    return { eventId: s.eventId, userId: id, facts: [row] };
  });
  data.members = async () => cards;
  data.card = async (_event, _reader, id) => cards.find((c) => c.userId === id) ?? null;
  data.profile = async (_event, _reader, id) => ({ id, name: "乔木", tagline: "做室内导览" });
  const find = () => match.find(owner, { query });
  return { s, cards, find, journal };
}

it.each([
  ["组队", 1, 2],
  ["开发", 2, 0],
  ["路演", 3, 1],
] as const)(
  "%s阶段的首位从对话找人交到读者手里时，仍按时段证据排序",
  async (_label, phase, index) => {
    const { cards, find } = group(phase);
    const response = await find();
    if (response.status !== "ok") throw new Error("没有得到推荐");
    expect(response.people.map((row) => row.reason)).toHaveLength(3);
    const expected = cards[index]!;
    const first = response.people[0]!;
    expect(first.id).toBe(expected.userId);
    expect(first.reason).toContain(expected.facts[0]!.text);
    expect(first.recommendation_id).toBeTruthy();
  },
);

it("同一时段仍先给有双向依据的人，不按名单或时段偏好挤掉", async () => {
  const { cards, find, s } = group(1);
  const reverse = fact("做过纸桥承重方案");
  s.me.cite.push(reverse);
  s.me.rank.push(reverse);
  const author = cards[1]!;
  s.needs.set(author.userId, needs("纸桥承重"));
  const response = await find();
  if (response.status !== "ok") throw new Error("没有得到推荐");
  expect(response.people[0]!.id).toBe(author.userId);
});

it.each([
  ["本场作品《河岸地图》的作者，演示了分层导航", true],
  ["我是《河岸地图》的作者", true],
  ["我不是《河岸地图》的作者", false],
  ["想认识《河岸地图》的作者", false],
  ["昨天在路演看过《河岸地图》的作者", false],
  ["《河岸地图》的作者是隔壁小队", false],
  ["我和《河岸地图》的作者一起参观", false],
] as const)("只接受明确的本人作品署名：%s", (line, accepted) => {
  expect(supports("认识做过地图的人", null, line)).toBe(accepted);
  expect(supports("找教地图制作的教练", null, line)).toBe(false);
  expect(supports("借用地图打印设备", "equipment", line)).toBe(false);
});
