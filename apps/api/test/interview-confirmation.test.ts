import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { conversations, messages } from "@jiaoji/agent/db";
import { users } from "@jiaoji/identity/db";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { BUILTIN_LENSES, EventContext, type ProposeResult } from "@jiaoji/schema";
import { createProfileModule, createProfileService } from "./support/local/profile";

let storage: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let profile: ReturnType<typeof createProfileModule>;
const origin = "https://interview.example";
beforeAll(async () => {
  storage = await createTestDb();
  db = storage.db as unknown as Db;
  profile = createProfileModule(db, async () => null, origin);
}, 60000);
afterAll(async () => storage?.pg.close());

async function session(person?: string) {
  const userId = person ?? randomUUID();
  if (!person) await db.insert(users).values({ id: userId, displayName: "苇溪" });
  const conversationId = randomUUID();
  await db.insert(conversations).values({ id: conversationId, userId, module: "profile" });
  let turn = 0;
  const say = async (content: string) => {
    turn++;
    await db.insert(messages).values({
      conversationId,
      seq: turn,
      role: "user",
      content,
      createdAt: new Date(Date.now() + turn * 1000),
    });
  };
  const call = async (name: string, payload: unknown) => {
    const tool = profile.tools.find((entry) => entry.definition.name === name)!;
    return tool.run({ userId, conversationId, turn }, payload, {
      emitUi: async () => randomUUID(),
    });
  };
  const propose = async (...ops: unknown[]) =>
    (await call("profile_propose", { ops })) as ProposeResult;
  const show = async (...facts: string[]) =>
    expect(await call("ui_confirm_facts", { facts })).toMatchObject({ delivered: true });
  const view = () => profile.service.view(userId);
  return { userId, conversationId, say, call, propose, show, view };
}
type Session = Awaited<ReturnType<typeof session>>;
const offer = "我能帮忙制作路线图";
const replacement = "我能组织完整的周末工作坊";

async function pending(room: Session, text = offer) {
  await room.say(text);
  const result = await room.propose({
    op: "add",
    block: "offers",
    value: { title: text },
    text,
    quote: text,
    origin: "said",
  });
  expect(result.applied[0]?.needs_confirm).toBe(true);
  const id = result.applied[0]!.fact_id!;
  await room.show(id);
  return id;
}
function confirm(room: Session, fact: string) {
  return room.propose({ op: "confirm", fact });
}
const replace = (fact: string) => ({
  op: "set",
  fact,
  value: { title: replacement },
  text: replacement,
  origin: "inferred",
});

it("否认、改错、换话题不是确认。重新发卡后本人明确答复才可确认", async () => {
  const room = await session();
  const fact = await pending(room);
  for (const answer of ["不对，先不要", "对，不过不是我负责", "我们换个话题吧"]) {
    await room.say(answer);
    expect((await confirm(room, fact)).rejected[0]?.code).toBe("forbidden");
    expect((await room.view()).pending).toContainEqual(expect.objectContaining({ id: fact }));
  }
  await room.show(fact);
  await room.say("对，就是这样。");
  expect((await confirm(room, fact)).rejected).toEqual([]);
  expect((await room.view()).pending).toHaveLength(0);
});

it("同一人另一次对话里的肯定答复不适用于本卡，内容改变后也不能沿用旧卡", async () => {
  const room = await session();
  const fact = await pending(room);
  const other = await session(room.userId);
  await other.say("确认");
  expect((await confirm(other, fact)).rejected[0]?.code).toBe("forbidden");
  await room.say("确认");
  const changed = await room.propose(replace(fact), { op: "confirm", fact });
  expect(changed.rejected).toMatchObject([{ index: 1, code: "forbidden" }]);
  expect((await room.view()).pending).toContainEqual(
    expect.objectContaining({ id: fact, text: replacement }),
  );
  await room.show(fact);
  await room.say("确认");
  expect((await confirm(room, fact)).rejected).toEqual([]);
});

it("代确认不能解除本人手改保护，重进时不把内部核对信息带给页面", async () => {
  const room = await session();
  const fact = await pending(room);
  const updated = "只能协助核对图例";
  await profile.service.userEdit(room.userId, fact, { text: updated, data: { title: updated } });
  await room.say("对");
  const attempts = await room.propose({ op: "confirm", fact }, replace(fact));
  expect(attempts.rejected).toHaveLength(2);
  expect(attempts.rejected[1]?.code).toBe("user_locked");
  const draft = await room.view();
  expect(draft.profile.facts.find((row) => row.id === fact)?.text).toBe(updated);
  expect(JSON.stringify(draft.cards)).not.toContain(room.conversationId);
});

async function ask(room: Session) {
  const options = ["绘图", "走访"].map((label) => ({
    label,
    writes: { block: "cover", value: { headline: "我喜欢" + label }, text: "我喜欢" + label },
  }));
  const result = await room.call("ui_ask", {
    questions: [{ question: "喜欢做什么？", multi: false, options }],
  });
  expect(result).toMatchObject({ delivered: true });
  return (result as { card: string }).card;
}
it("模型代选必须对应本轮实际选择，且不可覆盖本人手动改过的封面", async () => {
  const room = await session();
  await room.say("我想聊聊兴趣");
  const card = await ask(room);
  const choose = { op: "pick", card, choices: ["绘图"] };
  await room.say("先不选绘图");
  expect((await room.propose(choose)).rejected[0]?.code).toBe("forbidden");
  const repeated = await ask(room);
  await room.say("绘图");
  const applied = await room.propose({ ...choose, card: repeated });
  expect(applied.rejected).toEqual([]);
  const fact = applied.applied[0]!.fact_id!;
  const updated = "做图例核对的小苇";
  await profile.service.userEdit(room.userId, fact, { text: updated, data: { headline: updated } });
  const another = await ask(room);
  await room.say("走访");
  const result = await room.propose({ op: "pick", card: another, choices: ["走访"] });
  expect(result.rejected[0]?.code).toBe("user_locked");
  expect((await room.view()).profile.facts.find((row) => row.id === fact)?.text).toBe(updated);
});

it("不能把后续话题中的肯定回复套回过期卡，多项确认需明确确认全部", async () => {
  const room = await session();
  const first = await pending(room);
  await room.say("先跳过吧");
  await room.say("对");
  expect((await confirm(room, first)).rejected[0]?.code).toBe("forbidden");
  const second = await pending(room, replacement);
  await room.say("先不确认");
  await room.show(first, second);
  await room.say("对");
  expect((await confirm(room, first)).rejected[0]?.code).toBe("forbidden");
  await room.show(first, second);
  await room.say("都对");
  expect(
    (await room.propose({ op: "confirm", fact: first }, { op: "confirm", fact: second })).rejected,
  ).toEqual([]);
  expect((await room.view()).pending).toHaveLength(0);
});

it("快填的本人草稿可以在确认卡上明确答复，确认后助手仍不能改写", async () => {
  const room = await session();
  const start = await profile.service.readFirstStep(room.userId);
  const saved = await profile.service.saveFirstStep(room.userId, {
    draft_version: start.draft_version,
    material_ids: [],
    offer: { text: offer },
  });
  const fact = saved.offer!.id;
  await room.say("请核对我的快填");
  await room.show(fact);
  await room.say("确认");
  const reply = await confirm(room, fact);
  expect(reply.rejected).toEqual([]);
  expect((await room.view()).pending).toHaveLength(0);
  expect((await room.propose(replace(fact))).rejected[0]?.code).toBe("user_locked");
  expect((await profile.service.readFirstStep(room.userId)).offer).toMatchObject({
    id: fact,
    text: offer,
    confirmed: true,
  });
});

function fictionalEvent(kind: "academic" | "casual") {
  return EventContext.parse({
    id: randomUUID(),
    title: kind === "academic" ? "水系研讨会" : "河边写生活动",
    description: "仅用于核对虚构访谈场景",
    profile: {
      kind,
      audience: "绘图爱好者",
      size: 120,
      version: 1,
      phases: [{ id: "walk", label: "交流", goal: "讨论沿河路线" }],
      lens: BUILTIN_LENSES[kind],
      match_goals: [],
    },
  });
}
it("活动切换只改变追问语气和问题库，访谈中的事实、阶段及待确认供给可续写", async () => {
  const room = await session();
  const pendingId = await pending(room);
  const academic = fictionalEvent("academic");
  const casual = fictionalEvent("casual");
  const events = [academic, casual];
  const resume = () =>
    createProfileService(db, {
      eventContext: async (id) => events.find((event) => event.id === id) ?? null,
    });
  const first = resume();
  await first.bindEvent(room.userId, academic.id);
  const before = await first.context(room.userId);
  expect(before.lens_kind).toBe("academic");
  expect(before.lens.question_bank).toBe(academic.profile.lens.question_bank);
  const afterRestart = resume();
  await afterRestart.bindEvent(room.userId, casual.id);
  const after = await afterRestart.context(room.userId);
  expect(after.lens_kind).toBe("casual");
  expect(after.lens.question_bank).toBe(casual.profile.lens.question_bank);
  expect(after.lens.tone).not.toBe(before.lens.tone);
  expect(after.stage).toBe(before.stage);
  expect(after.draft).toEqual(before.draft);
  expect(after.draft).toContainEqual(
    expect.objectContaining({ id: pendingId, text: offer, needs_confirm: true }),
  );
});
