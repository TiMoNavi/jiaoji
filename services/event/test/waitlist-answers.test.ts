import { randomUUID } from "node:crypto";
import { outbox, type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { NotificationRequest, OwnedEvent } from "@jiaoji/schema";
import { createApp, type CardReader } from "@jiaoji/server";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { clients } from "../src/compose/clients";
import { modules } from "../src/compose/modules";
import { riverStudio, times } from "./fixtures/phase-samples";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

const origin = "https://paper.invalid";
const owner = randomUUID();
const first = randomUUID();
const waiting = randomUUID();
const question = {
  id: "idea",
  kind: "short_text",
  label: "想做什么",
  active: true,
  required: true,
};
const draft = { version: 1, answers: [{ question_id: question.id, value: "纸桥" }] };
const submission = { ...draft, submission_id: randomUUID() };

function server() {
  const options = {
    db,
    origin,
    token: randomUUID(),
    identityUrl: origin,
    fileUrl: origin,
    fetch: vi.fn<typeof fetch>(async () => {
      throw new Error("不应跨进程调用");
    }),
    clock: () => new Date(times.before),
  };
  const account = {
    id: owner,
    displayName: "小河",
    handle: null,
    avatarUpdatedAt: null,
    status: "active",
  };
  const cards = vi.fn<CardReader>(async () => new Map([[owner, { ...account }]]));
  const group = modules(options, {
    ...clients(options),
    cards,
    session: async (request) => request.headers.get("x-person"),
  });
  const { app } = createApp(group.routes);
  const call = (user: string, path: string, body?: unknown, method = "POST") =>
    app.request("/api/events" + path, {
      method,
      headers: { origin, "x-person": user, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  return { group, account, cards, call, network: options.fetch };
}

async function notices(id: string, source: Pick<Db, "select"> = db) {
  const rows = await source
    .select()
    .from(outbox)
    .where(and(eq(outbox.key, id), eq(outbox.topic, "notification.requested")));
  return rows.map((row) => NotificationRequest.parse(row.payload));
}

async function vacancy() {
  const sample = server();
  const { call, group, cards } = sample;
  const create = await call(owner, "", { ...riverStudio, join_policy: "open", capacity: 1 });
  const { id } = OwnedEvent.parse(await create.json());
  const published = await call(owner, "/" + id + "/publish");
  const { code } = OwnedEvent.parse(await published.json());
  const join = (user_id: string) => group.signups.join({ user_id, code: code! });
  expect(await join(first)).toEqual({ state: "active" });
  expect(await join(waiting)).toEqual({ state: "waitlisted" });
  const form = "/" + id + "/roster/form";
  const edit = { version: 0, enabled: true, questions: [question] };
  expect((await call(owner, form, edit, "PUT")).status).toBe(200);
  expect((await call(first, "/" + id + "/leave")).status).toBe(204);
  const actor = { event_id: id, user_id: waiting };
  const state = async () => (await group.signups.membership(actor)).member?.state;
  expect(await state()).toBe("waitlisted");
  expect(await notices(id)).toEqual([]);
  cards.mockClear();
  return {
    ...sample,
    id,
    state,
    complete: async () => (await group.rosters.registrationComplete(actor)).complete,
    save: () => call(waiting, form + "/mine/draft", draft, "PUT"),
    submit: () => call(waiting, form + "/mine/submit", submission),
  };
}

it("退出时缺必答，候补无邀请码存草稿不补，交卷按新答案补一次，只在锁外核实一次创建者", async () => {
  const { id, state, save, submit, complete, cards, network } = await vacancy();
  expect((await save()).status).toBe(200);
  expect(await state()).toBe("waitlisted");
  expect(await complete()).toBe(false);
  cards.mockClear();
  const transactions = vi.spyOn(db, "transaction");
  try {
    expect(await (await submit()).json()).toEqual({ replayed: false });
    expect(cards).toHaveBeenCalledOnce();
    expect(cards).toHaveBeenCalledWith([owner]);
    expect(transactions).toHaveBeenCalledOnce();
    expect(cards.mock.invocationCallOrder[0]).toBeLessThan(
      transactions.mock.invocationCallOrder[0]!,
    );
  } finally {
    transactions.mockRestore();
  }
  expect(await state()).toBe("active");
  expect(await complete()).toBe(true);
  expect(await (await submit()).json()).toEqual({ replayed: true });
  expect(await notices(id)).toMatchObject([
    { kind: "waitlist_promoted", recipient_ids: [waiting] },
  ]);
  expect(network).not.toHaveBeenCalled();
});

it("实际递补后事务出错，答卷、名额和通知全部回滚，同号重试仍能成功", async () => {
  const { id, group, submit, state, complete } = await vacancy();
  const recheck = group.signups.recheckAfterAnswers;
  let attempted: Awaited<ReturnType<typeof notices>> = [];
  vi.spyOn(group.signups, "recheckAfterAnswers").mockImplementationOnce(async (tx, eventId) => {
    await recheck(tx, eventId);
    attempted = await notices(eventId, tx);
    throw new Error("模拟递补后事务中断");
  });
  const result = await submit();
  expect(result.status).toBe(503);
  expect(attempted).toMatchObject([{ kind: "waitlist_promoted", recipient_ids: [waiting] }]);
  expect(await state()).toBe("waitlisted");
  expect(await complete()).toBe(false);
  expect(await notices(id)).toEqual([]);
  expect(await (await submit()).json()).toEqual({ replayed: false });
  expect(await state()).toBe("active");
  expect(await notices(id)).toHaveLength(1);
});

it("创建者注销消息还没落库也不能借补交入场", async () => {
  const { id, account, state, complete, submit, group } = await vacancy();
  account.status = "deleting";
  const recheck = vi.spyOn(group.signups, "recheckAfterAnswers");
  expect((await submit()).status).toBe(409);
  expect(recheck).not.toHaveBeenCalled();
  expect(await state()).toBe("waitlisted");
  expect(await complete()).toBe(false);
  expect(await notices(id)).toEqual([]);
});
