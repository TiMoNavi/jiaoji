import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { createApp } from "@jiaoji/server";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { needs, needTotals } from "../src/db";
import type { NeedSources } from "../src/needs/access";
import { eraseAccountNeeds, purgeExpiredNeeds } from "../src/needs/retention";
import { createNeedsModule } from "../src/needs/routes";
import { createNeedsService } from "../src/needs/service";

let database: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
const end = Date.parse("2027-02-20T10:00:00Z");
const month = 30 * 86_400_000;
const origin = "https://example.invalid";
const privateText = "想找室内巡检机器人低温测试场地";
const publicText = "需要两位同学试用展览导览图";
const input = (text = publicText) => ({ text, request_id: randomUUID() });
const hidden = () => ({ ...input(privateText), visibility: "recommendation_only" as const });

beforeAll(async () => {
  database = await createTestDb();
  db = database.db as unknown as Db;
}, 60_000);

afterAll(async () => {
  await database.pg.close();
});

function fixture() {
  const event = randomUUID(),
    other = randomUUID(),
    owner = randomUUID(),
    peer = randomUUID();
  const members = new Map<string, string>([
    [owner, randomUUID()],
    [peer, randomUUID()],
  ]);
  const blocked = new Set<string>();
  const state = {
    now: end - 100_000,
    template: "hackathon" as string | undefined,
    kind: "hackathon",
    status: "published",
    missing: false,
    deleting: false,
    endsAt: end as number | null,
  };
  return { event, other, owner, peer, members, blocked, state };
}

function connections({
  event,
  other,
  state,
  members,
  blocked,
}: ReturnType<typeof fixture>): NeedSources {
  return {
    events: {
      async gates({ event_ids }) {
        const ends_at = state.endsAt === null ? null : new Date(state.endsAt).toISOString();
        return {
          events: event_ids
            .filter((id) => id === event || id === other)
            .map((id) => ({ id, status: state.status, ends_at })),
        };
      },
      async context({ event_id }) {
        const profile = { kind: state.kind, template_id: state.template };
        return { context: state.missing ? null : { id: event_id, profile } };
      },
    },
    identity: {
      async cards({ ids }) {
        return {
          cards: ids.map((id) => ({ id, status: blocked.has(id) ? "disabled" : "active" })),
        };
      },
      async isDeleting() {
        return { deleting: state.deleting };
      },
    },
    signups: {
      async roster() {
        return { members: [...members].map(([id, admission_id]) => ({ id, admission_id })) };
      },
    },
  };
}

function setup() {
  const sample = fixture();
  const sources = connections(sample);
  const clock = () => new Date(sample.state.now);
  return { ...sample, sources, clock, service: createNeedsService(db, sources, clock) };
}

it("未发布画像也可分场保存多条、按请求去重，不把申请的账号或场次写进输出", async () => {
  const { owner, event, other, service } = setup();
  const body = { ...input(), category: "time" as const };
  const [first, retry] = await Promise.all([
    service.create(owner, event, body),
    service.create(owner, event, body),
  ]);
  expect(first).toEqual(retry);
  expect(first).toMatchObject({
    text: publicText,
    version: 1,
    category: "time",
    visibility: "members",
    status: "active",
  });
  expect(first).not.toHaveProperty("user_id");
  expect(first).not.toHaveProperty("admission_id");
  expect(first).not.toHaveProperty("request_id");
  const second = await service.create(owner, event, hidden());
  const own = await service.own(owner, event);
  expect(own).toMatchObject({ writable: true, default_visibility: "members" });
  expect(own.items.map((item) => item.id).sort()).toEqual([first.id, second.id].sort());
  expect((await service.own(owner, other)).items).toEqual([]);
});

it("论坛取当前模板，老活动取类型。默认、手动修改、资料不可用不退回公开", async () => {
  const { owner, event, service, state } = setup();
  state.template = "forum";
  expect((await service.own(owner, event)).default_visibility).toBe("recommendation_only");
  const first = await service.create(owner, event, input());
  expect(first.visibility).toBe("recommendation_only");
  const changed = await service.update(owner, event, first.id, {
    version: 1,
    visibility: "members",
    category: "data",
  });
  expect(changed).toMatchObject({ version: 2, visibility: "members", category: "data" });
  expect(
    await service.update(owner, event, first.id, { version: 2, category: null }),
  ).toMatchObject({ category: null });
  state.template = undefined;
  state.kind = "forum";
  expect((await service.create(owner, event, input())).visibility).toBe("recommendation_only");
  state.template = "academy";
  expect((await service.own(owner, event)).default_visibility).toBe("members");
  state.missing = true;
  await expect(service.create(owner, event, input())).rejects.toMatchObject({
    code: "unavailable",
  });
});

it("公开项同场可见，混合私密项时不给任何反向依据，排序原文和标记不被序列化", async () => {
  const { owner, event, other, peer, service } = setup();
  const first = await service.create(owner, event, input());
  const second = await service.create(owner, event, { ...hidden(), category: "equipment" });
  const { items } = await service.member(peer, event, owner);
  expect(items).toEqual([{ id: first.id, version: 1, text: publicText, category: null }]);
  const evidence = (await service.evidence(peer, event, [owner])).get(owner)!;
  expect(evidence.hasPrivate).toBe(true);
  expect(evidence.memberTexts).toEqual([publicText]);
  expect(evidence.rank).toHaveLength(2);
  expect(evidence.rank).toContainEqual({
    id: second.id,
    text: privateText,
    version: 1,
    category: "equipment",
  });
  expect(evidence.cite).toEqual([]);
  expect(JSON.stringify(evidence)).toBe('{"cite":[]}');
  expect((await service.evidence(peer, other, [owner])).size).toBe(0);
  expect((await service.member(peer, other, owner)).items).toEqual([]);
  await service.stop(owner, event, second.id, { version: 1 });
  const latest = (await service.evidence(peer, event, [owner])).get(owner)!;
  expect(latest.cite).toEqual(items);
  expect(latest.hasPrivate).toBe(false);
  await service.update(owner, event, first.id, { version: 1, visibility: "recommendation_only" });
  expect((await service.member(peer, event, owner)).items).toEqual([]);
  const redacted = (await service.evidence(peer, event, [owner])).get(owner);
  expect(redacted?.cite).toEqual([]);
  expect(redacted?.memberTexts).toEqual([]);
});

it("本人持最新版本才能改，不能跨场改、替别人停用或用旧请求复活", async () => {
  const { owner, event, other, peer, service } = setup();
  const body = input();
  const { id } = await service.create(owner, event, body);
  await expect(service.stop(peer, event, id, { version: 1 })).rejects.toMatchObject({
    code: "not_found",
  });
  await expect(
    service.update(owner, other, id, { version: 1, text: "跨场改" }),
  ).rejects.toMatchObject({ code: "not_found" });
  const edit = (text: string) => service.update(owner, event, id, { text, version: 1 });
  const results = await Promise.allSettled([edit("想找灯光师"), edit("想找摄影师")]);
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  await expect(service.stop(owner, event, id, { version: 1 })).rejects.toMatchObject({
    code: "conflict",
  });
  const stopped = await service.stop(owner, event, id, { version: 2 });
  expect(stopped).toMatchObject({ version: 3, status: "stopped" });
  expect(await service.stop(owner, event, id, { version: 2 })).toEqual(stopped);
  expect(await service.create(owner, event, body)).toEqual(stopped);
  await expect(
    service.update(owner, event, id, { version: 3, text: "重开" }),
  ).rejects.toMatchObject({ code: "conflict" });
  expect((await service.evidence(peer, event, [owner])).size).toBe(0);
});

it("退出、被移出、账号不可用、再次入场都不能继续暴露旧数据", async () => {
  const { owner, peer, event, state, service, members, blocked } = setup();
  const body = input();
  const { id } = await service.create(owner, event, body);
  state.status = "draft";
  await expect(service.create(owner, event, input())).rejects.toMatchObject({ code: "not_found" });
  state.status = "published";
  blocked.add(owner);
  expect((await service.member(peer, event, owner)).items).toEqual([]);
  await expect(service.create(owner, event, input())).rejects.toMatchObject({ code: "forbidden" });
  blocked.clear();
  members.delete(owner);
  await expect(service.own(owner, event)).rejects.toMatchObject({ code: "forbidden" });
  expect((await service.evidence(peer, event, [owner])).size).toBe(0);
  members.set(owner, randomUUID());
  await expect(service.create(owner, event, body)).rejects.toMatchObject({ code: "conflict" });
  expect((await service.own(owner, event)).items).toEqual([]);
  await expect(service.stop(owner, event, id, { version: 1 })).rejects.toMatchObject({
    code: "not_found",
  });
  expect((await service.evidence(peer, event, [owner])).size).toBe(0);
  members.delete(peer);
  await expect(service.member(peer, event, owner)).rejects.toMatchObject({ code: "forbidden" });
});

it("提前到期与整场结束都按恰好到点失效，结束后只给本人回看", async () => {
  const { owner, event, peer, service, state } = setup();
  const at = (time: number) => new Date(time).toISOString();
  await expect(
    service.create(owner, event, { ...input(), expires_at: at(state.now) }),
  ).rejects.toMatchObject({ code: "validation_failed" });
  await expect(
    service.create(owner, event, { ...input(), expires_at: at(end + 1) }),
  ).rejects.toMatchObject({ code: "validation_failed" });
  const first = await service.create(owner, event, { ...input(), expires_at: at(end - 1) });
  const second = await service.create(owner, event, input());
  state.now = end - 1;
  expect((await service.member(peer, event, owner)).items.map((item) => item.id)).toEqual([
    second.id,
  ]);
  await expect(
    service.update(owner, event, first.id, { version: 1, expires_at: null }),
  ).rejects.toMatchObject({ code: "conflict" });
  state.now = end;
  expect((await service.evidence(peer, event, [owner])).size).toBe(0);
  expect((await service.member(peer, event, owner)).items).toEqual([]);
  expect(await service.own(owner, event)).toMatchObject({
    writable: false,
    items: [{ status: "expired" }, { status: "expired" }],
  });
  await expect(service.create(owner, event, input())).rejects.toMatchObject({ code: "conflict" });
  await expect(service.stop(owner, event, second.id, { version: 1 })).rejects.toMatchObject({
    code: "conflict",
  });
});

it("满30天即使任务积压也不再可读，重试只累加一次匿名数量。故障不误删", async () => {
  const { owner, event, other, service, state, clock, sources } = setup();
  await service.create(owner, event, hidden());
  await service.create(owner, event, input());
  await service.create(owner, other, input());
  state.now = end + month - 1;
  const purge = () => purgeExpiredNeeds(db, sources, clock);
  expect(await purge()).toBe(0);
  expect((await service.own(owner, event)).items).toHaveLength(2);
  state.now++;
  expect((await service.own(owner, event)).items).toEqual([]);
  const rows = () => db.select().from(needs).where(eq(needs.eventId, event));
  const failing = {
    ...sources,
    events: {
      ...sources.events,
      async gates() {
        throw Error("offline");
      },
    },
  };
  await expect(purgeExpiredNeeds(db, failing, clock)).rejects.toThrow();
  expect(await rows()).toHaveLength(2);
  await Promise.all([purge(), purge()]);
  expect(await purge()).toBe(0);
  expect(await rows()).toHaveLength(0);
  expect(await db.select().from(needTotals).where(eq(needTotals.eventId, event))).toEqual([
    { eventId: event, total: 2 },
  ]);
});

it("注销重新检查身份，只清本人全部场次，重复到达不误伤同场成员", async () => {
  const { owner, peer, event, other, service, state, sources } = setup();
  await service.create(owner, event, hidden());
  await service.create(owner, other, input());
  await service.create(peer, event, input());
  const erase = () => db.transaction((tx) => eraseAccountNeeds(tx, sources.identity, owner));
  const rows = () => db.select().from(needs).where(eq(needs.userId, owner));
  await erase();
  expect(await rows()).toHaveLength(2);
  state.deleting = true;
  await erase();
  await erase();
  expect(await rows()).toEqual([]);
  expect((await service.own(peer, event)).items).toHaveLength(1);
});

function endpoint(fixture: ReturnType<typeof setup>, database: Db = db) {
  const { event, clock, sources } = fixture;
  const authenticate = async (request: Request) => request.headers.get("Cookie");
  const service = createNeedsService(database, sources, clock);
  const { app } = createApp([createNeedsModule(service, authenticate, origin)]);
  return (actor: string, method = "GET", path = "", body?: unknown, source = origin) =>
    app.request("/api/match/events/" + event + "/needs" + path, {
      method,
      headers: { Origin: source, Cookie: actor, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
}

it("接口校验登录、来源、字段、联系方式与长度，只接受会话本人", async () => {
  const sample = setup();
  const { owner, peer } = sample;
  const send = endpoint(sample);
  expect((await send("")).status).toBe(401);
  expect((await send(owner, "POST", "", hidden(), "https://elsewhere.invalid")).status).toBe(403);
  for (const bad of [
    { ...hidden(), user_id: peer },
    input("  "),
    input("hello@example.invalid"),
    input("组".repeat(2000)),
    { ...hidden(), category: "bogus" },
  ]) {
    expect((await send(owner, "POST", "", bad)).ok).toBe(false);
  }
  const created = await send(owner, "POST", "", hidden());
  expect(created.ok).toBe(true);
  const { id } = (await created.json()) as { id: string };
  const visible = await send(peer, "GET", "/members/" + owner);
  expect(visible.headers.get("cache-control")).toContain("no-store");
  expect(await visible.json()).toEqual({ items: [] });
  expect(
    await (await send(owner, "PATCH", "/" + id, { version: 1, visibility: "members" })).json(),
  ).toMatchObject({ version: 2 });
  expect(
    await (await send(owner, "POST", "/" + id + "/stop", { version: 2 })).json(),
  ).toMatchObject({ status: "stopped" });
  expect(await (await send(owner)).json()).toMatchObject({ items: [{ id, status: "stopped" }] });
});

it("数据库带参数失败时，通用错误处理和日志都收不到输入的私密原文", async () => {
  const sample = setup();
  const broken = new Proxy(db, {
    get() {
      throw Error("params: " + privateText);
    },
  });
  const send = endpoint(sample, broken);
  const log = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  const errors = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  try {
    const reply = await send(sample.owner, "POST", "", hidden());
    expect(reply.status).toBe(503);
    expect(await reply.text()).not.toContain(privateText);
    expect(log.mock.calls.some(([line]) => String(line).includes('"status":503'))).toBe(true);
    expect(JSON.stringify([log.mock.calls, errors.mock.calls])).not.toContain(privateText);
  } finally {
    log.mockRestore();
    errors.mockRestore();
  }
});

it("找不到原起始配置时不把需要默认公开", async () => {
  const { owner, event, state, service } = setup();
  state.template = "missing";
  await expect(service.create(owner, event, input())).rejects.toMatchObject({
    code: "unavailable",
  });
});
