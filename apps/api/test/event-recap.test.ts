import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { users } from "@jiaoji/identity/db";
import { createModelDrafter } from "@jiaoji/event";
import { EventRecap } from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createActivityModule } from "./support/local/activity";
import { createEventModule } from "./support/local/events";

const origin = "https://recap.invalid";
const host = randomUUID();
const guest = randomUUID();
const opens = "2037-05-12T18:00:00+08:00";
const ends = "2037-05-12T21:00:00+08:00";
let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;

beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
  await db.insert(users).values([
    { id: host, displayName: "小禾" },
    { id: guest, displayName: "小满" },
  ]);
}, 60000);
afterAll(async () => memory?.pg.close());

const written = "我们一起走完了折纸环节，作品墙上留下了 1 件作品。";

function assembly() {
  const time = { value: opens };
  const clock = () => new Date(time.value);
  const login = async (request: Request) => request.headers.get("x-person");
  const send = vi.fn<typeof fetch>(async () =>
    Response.json({
      choices: [{ message: { content: JSON.stringify({ text: written }) } }],
    }),
  );
  const drafter = createModelDrafter({ baseUrl: origin, key: "", model: "sample", request: send });
  const events = createEventModule(db, login, origin, { clock, drafter });
  const activity = createActivityModule(db, login, origin, { clock });
  const { app } = createApp([events.register, activity.register]);
  const call = (id: string, user: string) =>
    app.request(origin + "/api/events/" + id + "/recap", {
      method: "POST",
      headers: { origin, "content-type": "application/json", "x-person": user },
      body: "{}",
    });
  return { time, send, call, service: events.service, boards: activity.service };
}

async function prepare({ service, boards }: ReturnType<typeof assembly>) {
  const { id } = await service.create(host, {
    title: "纸船交流夜",
    location: "江堤",
    starts_at: opens,
    ends_at: ends,
    audience: "仅主办方知道",
  });
  const live = await service.publish(host, id);
  await service.join(guest, live.code!);
  const session = {
    id: randomUUID(),
    title: "折纸环节",
    starts_at: opens,
    ends_at: ends,
    track: "",
    speaker: "小禾",
    location: "",
    description: "环节备注",
  };
  await boards.create(host, id, { kind: "schedule", config: { items: [session] } });
  const checkin = await boards.create(host, id, { kind: "checkin" });
  await boards.act(host, id, checkin.id, {
    action: "mark",
    input: { user_id: guest, present: true },
    request_id: randomUUID(),
  });
  const board = await boards.create(host, id, { kind: "board" });
  await boards.act(guest, id, board.id, {
    action: "submit",
    input: { title: "纸船一号", summary: "个人作品", url: "" },
    request_id: randomUUID(),
  });
  return id;
}

it("同进程从实际报名、签到、日程和作品得到数字和环节名，不带作品、人名和面向人群，不代发", async () => {
  const api = assembly();
  const id = await prepare(api);
  expect((await api.call(id, host)).status).toBe(409);
  api.time.value = ends;
  expect((await api.call(id, guest)).status).toBe(404);
  const response = await api.call(id, host);
  expect(response.status).toBe(200);
  const recap = EventRecap.parse(await response.json());
  expect(recap.source).toBe("ai");
  expect(recap.text).toContain("纸船交流夜");
  expect(recap.text).toContain(written);
  expect(api.send).toHaveBeenCalledTimes(1);
  const request = String(api.send.mock.calls[0]![1]?.body);
  const body = JSON.parse(request);
  expect(JSON.parse(body.messages[1].content)).toMatchObject({
    title: "纸船交流夜",
    sessions: ["折纸环节"],
    attendees: 1,
    projects: 1,
  });
  expect(request).not.toMatch(/小禾|小满|江堤|环节备注|纸船一号|个人作品|仅主办方/u);
  for (const key of [id, host, guest]) expect(request).not.toContain(key);
  expect((await api.service.get(host, id)).announcement).toBe("");
});
