import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { emptySession } from "../src/service/sessions";
import { check, keys, legacy, prefix, redis, sample, store } from "./fixtures/scoped-sessions";

check("只清本场，保留同人另一场和独立联系方式等无关键，重复清理幂等", async () => {
  const sessions = store();
  const a = sample(),
    b = sample(a.event),
    other = sample(randomUUID(), a.viewer, a.target);
  const safe = other.record();
  await sessions.set(a.key, a.record());
  await sessions.set(b.key, b.record());
  await sessions.set(other.key, safe);
  const untouched = await legacy(a.key);
  await sessions.eraseEvent(a.event);
  await sessions.eraseEvent(a.event);
  expect(await sessions.get(a.key)).toEqual(emptySession());
  expect(await sessions.get(b.key)).toEqual(emptySession());
  expect(await sessions.get(other.key)).toEqual(safe);
  expect(await redis.exists(untouched)).toBe(1);
  expect((await keys()).join()).not.toContain(a.event);
});

check("注销本人和他在别人对话里的记录都失效，多个候选也不漏，旧键只按本人精准清理", async () => {
  const sessions = store();
  const a = sample(),
    b = sample(randomUUID(), randomUUID(), a.viewer),
    c = sample(b.event, b.viewer);
  const untouched = c.record();
  await sessions.set(a.key, a.record());
  await sessions.set(b.key, b.record());
  await sessions.set(c.key, untouched);
  const mine = await legacy(a.key);
  const theirs = await legacy(b.key);
  const outside = await legacy(a.key + ":outside");
  const unrelated = await legacy(a.viewer + ":something-else");
  await sessions.eraseUser(a.viewer);
  await sessions.eraseUser(a.viewer);
  expect(await sessions.get(a.key)).toEqual(emptySession());
  expect(await sessions.get(b.key)).toEqual(emptySession());
  expect(await sessions.get(c.key)).toEqual(untouched);
  expect(await redis.exists(mine)).toBe(0);
  expect(await redis.exists(theirs, outside, unrelated)).toBe(3);
  expect((await keys()).join()).not.toContain(a.viewer);
});

check("候选仅出现在各类记录之一时也能清理，文本中提到编号不会误删", async () => {
  const sessions = store(),
    target = randomUUID();
  const entries = [
    { known: [target] },
    { interested: [target] },
    { skipped: [target] },
    { seen: [target] },
    { briefs: { [target]: { reason: "一起参加展览" } } },
    {
      runs: [
        {
          id: randomUUID(),
          query: "找木工",
          angles: { main: "手艺" },
          people: [{ id: target, angle: "main", fit: "direct" as const, coverage: [] }],
        },
      ],
    },
    { drafts: [{ id: randomUUID(), person: target, note: "聊一聊" }] },
  ];
  const fixtures = entries.map(() => sample());
  const other = sample();
  const safe = { ...other.record(), hints: [target] };
  await sessions.set(other.key, safe);
  for (const [index, room] of fixtures.entries()) {
    await sessions.set(room.key, { ...room.record(), seen: [], ...entries[index] });
  }
  await sessions.eraseUser(target);
  for (const room of fixtures) expect(await sessions.get(room.key)).toEqual(emptySession());
  expect(await sessions.get(other.key)).toEqual(safe);
});

check("候选被替换后旧索引不会误删新一轮对话，脏索引也需复查当前归属", async () => {
  const sessions = store();
  const { key, record, target } = sample();
  await sessions.set(key, record());
  const current = await sessions.get(key);
  const now = randomUUID();
  current.seen = [now];
  await sessions.set(key, current);
  const stale = prefix + "user:" + target;
  expect(await redis.exists(stale)).toBe(0);
  await redis.zadd(stale, Date.now() + 60000, key);
  await sessions.eraseUser(target);
  expect(await sessions.get(key)).toEqual(current);
  expect(await redis.exists(stale)).toBe(0);
  await sessions.eraseUser(now);
  expect(await sessions.get(key)).toEqual(emptySession());
});

check("到期清理先于旧调用写回时，已删除的会话不会复活", async () => {
  const sessions = store();
  const { key, record, event } = sample();
  await sessions.set(key, record());
  const pending = await sessions.get(key);
  await sessions.eraseEvent(event);
  await expect(sessions.set(key, pending)).rejects.toThrow("会话");
  expect(await sessions.get(key)).toEqual(emptySession());
});

check("首次推荐尚在进行时注销候选，旧结果不得首次写入，其他会话仍可保存", async () => {
  const sessions = store();
  const a = sample(),
    b = sample();
  const pending = Object.assign(await sessions.get(a.key), a.record());
  const other = Object.assign(await sessions.get(b.key), b.record());
  await sessions.eraseUser(a.target);
  await expect(sessions.set(a.key, pending)).rejects.toThrow("会话");
  expect(await sessions.get(a.key)).toEqual(emptySession());
  await sessions.set(b.key, other);
  expect(await sessions.get(b.key)).toEqual(other);
});

check("同一场多批清理含过期索引，全部清理后仍能安全重试", async () => {
  const sessions = store(),
    event = randomUUID();
  const examples = Array.from({ length: 81 }, () => sample(event));
  await Promise.all(examples.map((item) => sessions.set(item.key, item.record())));
  await redis.del(examples[0]!.dataKey);
  await sessions.eraseEvent(event);
  await sessions.eraseEvent(event);
  for (const item of examples) expect(await sessions.get(item.key)).toEqual(emptySession());
  expect((await keys()).filter((k) => k.startsWith(prefix + "data:"))).toHaveLength(0);
});

check(
  "300 人参加两场时，注销只清本人与把他列作候选的对话，清场不串场",
  async () => {
    const mirror = redis.duplicate();
    const writer = store(),
      reader = store(mirror);
    const people = Array.from({ length: 300 }, () => randomUUID());
    const event = randomUUID(),
      other = randomUUID();
    function enroll(id: typeof event) {
      return people.map((person, i) => sample(id, person, people[(i + 1) % people.length]!));
    }
    async function left(items: ReturnType<typeof enroll>) {
      const records = await Promise.all(items.map((item) => reader.get(item.key)));
      return records.filter((row) => row.eventId).length;
    }
    const first = enroll(event),
      second = enroll(other);
    try {
      await mirror.connect();
      for (const items of [first, second]) {
        await Promise.all(items.map((item) => writer.set(item.key, item.record())));
        expect(await left(items)).toBe(300);
      }
      await writer.eraseUser(people[0]!);
      expect(await left(first)).toBe(298);
      expect(await left(second)).toBe(298);
      await reader.eraseEvent(event);
      expect(await left(first)).toBe(0);
      expect(await left(second)).toBe(298);
      await writer.eraseEvent(other);
      expect(await left(second)).toBe(0);
      const personal = (await keys()).filter(
        (key) => !key.includes(":fence:") && !key.endsWith(":sequence"),
      );
      expect(personal).toEqual([]);
    } finally {
      mirror.disconnect();
    }
  },
  20_000,
);
