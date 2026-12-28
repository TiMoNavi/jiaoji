import { expect, it } from "vitest";
import { phrases } from "./fixtures/candidate-phrases";
import { candidateRoom } from "./fixtures/candidate-room";

const book = "参与旧书装帧";
const clay = "在工作室做陶土茶杯";
// 这批原文里有明确交集的人先刷到。未命中任何词时保留名单原有顺序。
const first = new Set([
  "木槿",
  "乔风",
  "麦苗",
  "小麦",
  "谷雨",
  "宇禾",
  "凌北",
  "青芒",
  "浅溪",
  "谷禾",
  "天青",
  "木棉",
  "长风",
]);

it("虚构措辞覆盖不同角色，姓名、问题和原话没有重复", () => {
  expect(phrases.length).toBeGreaterThanOrEqual(40);
  for (const key of [0, 1, 2])
    expect(new Set(phrases.map((row) => row[key])).size).toBe(phrases.length);
});

it.each(phrases)("%s · %s → %s", async (name, question, original, role) => {
  const room = candidateRoom(question);
  const a = room.add("书禾", book);
  const b = room.add("砚清", clay);
  const target = room.add(name, original, role);
  const card = await room.swipe();
  const order = room.claim.mock.calls[0]![0].candidates;
  const priority = order.find((row) => row.userId === target.user_id)!.tier;
  expect(Boolean(priority)).toBe(first.has(name));
  const expected = first.has(name) ? [target, a, b] : [a, b, target];
  expect(card.map((item) => item.id)).toEqual(expected.map((person) => person.user_id));
  expect(card.map((item) => item.display_name)).toContain(name);
  const planet = await room.planet();
  expect(planet.items.map((item) => item.display_name)).toEqual(["书禾", "砚清", name]);
  expect(room.claim.mock.calls[1]![0].candidates.map((row) => row.tier)).toEqual([0, 0, 0]);
  expect(room.prompts).toHaveLength(0);
  await room.find();
  expect(room.seen).toHaveLength(3);
  expect(new Set(room.seen)).toEqual(new Set([book, clay, original]));
  expect(room.prompts.join("")).not.toMatch(/评分专用材料|不可转发的活动计划/u);
});

it("天使投资人仅有职业自述，也能排在刷卡前面并进入模型；文案核对失败后保留人和原话", async () => {
  const text = "天使投资人";
  const room = candidateRoom("想认识做投资的人", text);
  room.add("书禾", book);
  room.add("砚清", clay);
  const target = room.add("木槿", text, "identity");
  const cards = await room.swipe();
  expect(cards[0]).toMatchObject({
    id: target.user_id,
    kind: "member",
    reason: "TA 写道「天使投资人」",
  });
  const result = await room.find();
  expect(room.seen[0]).toBe(text);
  expect(result.people).toHaveLength(1);
  expect(result.people[0]).toMatchObject({
    id: target.user_id,
    name: "木槿",
    tagline: text,
    reason: "TA 写道「天使投资人」",
  });
  expect(result.people[0]?.recommendation_id).toBeTruthy();
  expect(result.people[0]?.reason).not.toMatch(/愿意|出资|可以帮/u);
});

it.each([
  { claim: "有天使投资经验" },
  { claim: "愿意出资给创业项目" },
  { claim: "本人是天使投资人，经验年限未说明" },
  { criterion: "有天使投资经验" },
  { criterion: "做过天使投资", claim: "愿意出资给创业项目" },
])("评估里推测了身份以外的能力时仍交付原话，%j", async (assessment) => {
  const text = "天使投资人";
  const room = candidateRoom("想认识做投资的人", text, assessment);
  const target = room.add("木槿", text, "identity");
  const result = await room.find();
  expect(result.people).toHaveLength(1);
  expect(result.people[0]).toMatchObject({
    id: target.user_id,
    reason: "TA 写道「天使投资人」",
    fit: "weak",
  });
  expect(result.solved).toBe(false);
  expect(JSON.stringify(result)).not.toMatch(/做过|经验|出资|愿意/u);
});

it("评语夸大且摘录是编造的，不能用身份自述补成依据", async () => {
  const text = "天使投资人";
  const room = candidateRoom("想认识做投资的人", text, {
    claim: "有天使投资经验",
    quote: "做过五年投资",
  });
  room.add("木槿", text, "identity");
  const result = await room.find();
  expect(room.seen).toEqual([text]);
  expect(result.people).toEqual([]);
});

it("原问题提到经验时保留近况原话，不以近况证明能力", async () => {
  const text = "我在筹备播客";
  const room = candidateRoom("想认识有播客制作经验的人", text);
  const person = room.add("南星", text, "now");
  const result = await room.find();
  expect(result.people[0]).toMatchObject({
    id: person.user_id,
    reason: "TA 写道「我在筹备播客」",
    fit: "weak",
  });
  expect(result.solved).toBe(false);
});

it("第 67 位在词面上没有命中也要送评，星球只展示 24 位", async () => {
  const last = "用 Lightroom 校正人像色温";
  const room = candidateRoom("能帮忙把照片的颜色调自然吗", last);
  const expected = Array.from({ length: 66 }, (_, i) => "做过照片调色课程练习第" + (i + 1) + "期");
  for (const [index, text] of expected.entries()) room.add("练习者" + index, text);
  const target = room.add("春山", last);
  const stars = await room.planet();
  expect(stars.items).toHaveLength(24);
  expect(room.claim.mock.calls[0]![0].candidates).toHaveLength(67);
  expect(room.prompts).toHaveLength(0);
  const result = await room.find();
  expect(room.seen).toHaveLength(67);
  expect(new Set(room.seen)).toEqual(new Set([...expected, last]));
  expect(result.people[0]?.id).toBe(target.user_id);
});

it("仅跳过、撤权、退场、免打扰、积压满额和无引用授权的人缺席三个入口", async () => {
  const room = candidateRoom("找调色师");
  const stay = room.add("砚清", clay);
  room.skipped.add(room.add("已跳过", "拍过广告").user_id);
  const revoked = room.add("已撤权", "Vlog 录制");
  room.s.people = room.s.people.filter((p) => p !== revoked);
  const quit = room.add("已退场", "编导");
  room.s.members = room.s.members.filter((m) => m.id !== quit.user_id);
  room.ledger.setLimit(room.add("免打扰", "担任灯光师").user_id, { quiet: true });
  const full = room.add("积压已满", "会调色");
  for (let i = 0; i < 20; i++) room.ledger.addRequest(full.user_id);
  room.add("只授权排序", "只用于排序的摄影经历").cite = [];
  expect((await room.swipe()).map((p) => p.id)).toEqual([stay.user_id]);
  expect((await room.planet()).items.map((p) => p.id)).toEqual([stay.user_id]);
  await room.find();
  expect(room.seen).toEqual([clay]);
});

it("写了兴趣的人能入候选，模型误把兴趣当成教学经验时不交付这个判断", async () => {
  const text = "每周六去公园玩飞盘";
  const room = candidateRoom("找飞盘教练", text);
  room.add("天青", text, "interest");
  expect((await room.swipe())[0]).toMatchObject({
    kind: "member",
    reason: "TA 的兴趣栏写着「每周六去公园玩飞盘」",
  });
  const result = await room.find();
  expect(room.seen).toEqual([text]);
  expect(result.people).toEqual([]);
});
