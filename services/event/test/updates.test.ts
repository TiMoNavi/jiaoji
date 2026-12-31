import { randomUUID } from "node:crypto";
import { createApp, httpGuards } from "@jiaoji/server";
import { EVENT_STREAM } from "@jiaoji/service-kit";
import { afterEach, expect, it, vi } from "vitest";
import type { EventSignups } from "../src/service";
import { UpdateFeed } from "../src/updates/feed";
import { streamReader } from "../src/updates/reader";
import { registerUpdates } from "../src/updates/stream";

const id = randomUUID();
const actor = randomUUID();
const block = randomUUID();
const origin = "https://paper.invalid";
function record(topic: string, body: object = {}, key = id) {
  return ["topic", topic, "key", key, "payload", JSON.stringify({ event_id: id, ...body })];
}

function dashboard() {
  const access = { user: actor as string | null, manager: true };
  const updates = new UpdateFeed();
  const { signedIn } = httpGuards(async () => access.user, origin);
  const signups: EventSignups = {
    membership: async ({ event_id }) => ({
      member:
        event_id === id
          ? {
              event_id,
              state: "active",
              role: "member",
              joined_at: null,
              duties: access.manager ? ["admin"] : [],
            }
          : null,
    }),
    found: vi.fn(),
    drop: vi.fn(),
    memberships: vi.fn(),
    roles: vi.fn(),
    counts: vi.fn(),
    organizers: vi.fn(),
    admitPending: vi.fn(),
  };
  const { app } = createApp([(api) => registerUpdates(api, { updates, signups, signedIn })]);
  const open = async (eventId = id, signal?: AbortSignal) =>
    app.request(origin + "/api/events/" + eventId + "/updates", { signal });
  return { updates, access, open };
}

async function channel() {
  const scene = dashboard();
  scene.updates.open();
  const response = await scene.open();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(response.headers.get("content-type")).toContain("text/event-stream");
  const reader = response.body!.getReader();
  const read = async () => new TextDecoder().decode((await reader.read()).value);
  expect(await read()).toBe(": ready\n\n");
  return { ...scene, read, reader };
}

afterEach(() => {
  vi.useRealTimers();
});

it("本场管理者才能订阅，关闭投递时不得声称已连通", async () => {
  const { open, updates, access } = dashboard();
  expect((await open()).status).toBe(503);
  updates.open();
  expect((await open(randomUUID())).status).toBe(404);
  access.manager = false;
  expect((await open()).status).toBe(404);
  access.user = null;
  expect((await open()).status).toBe(401);
});

it("合并一批报名、步骤与板块，只给本场变化范围，重复及损坏消息不串场", async () => {
  const { updates, read, reader } = await channel();
  const member = record("event.member.changed", { user_id: actor, state: "active" });
  updates.receive(member);
  updates.receive(member);
  updates.receive(record("activity.instance.changed", { activity_id: block }));
  updates.receive(
    record("activity.instance.changed", { activity_id: randomUUID(), unexpected: "private" }),
  );
  updates.receive(
    record("activity.instance.changed", { activity_id: randomUUID(), event_id: randomUUID() }),
  );
  updates.receive(record("activity.instance.changed", { activity_id: randomUUID() }, randomUUID()));
  updates.receive(["key", id, "topic", "event.duties.changed", "payload", "{"]);
  updates.receive(record("event.phase.changed", { phase_id: "internal" }));
  expect(await read()).toBe(
    'data: {"scope":"enrollment"}\n\ndata: {"scope":"activity","activity_id":"' +
      block +
      '"}\n\ndata: {"scope":"event"}\n\n',
  );
  await reader.cancel();
  updates.close();
});

it("举报只刷新本场管理者的提示，不发正文、目标编号或举报人", async () => {
  const { updates, read, reader } = await channel();
  updates.receive(record("event.reports.changed", { reporter_id: actor }));
  updates.receive(record("event.reports.changed", { reason: "advertising" }));
  updates.receive(record("event.reports.changed", { event_id: randomUUID() }));
  updates.receive(record("event.reports.changed", {}, randomUUID()));
  updates.receive(record("event.settings.changed"));
  expect(await read()).toBe('data: {"scope":"event"}\n\n');
  updates.receive(record("event.reports.changed"));
  updates.receive(record("event.reports.changed"));
  expect(await read()).toBe('data: {"scope":"notification"}\n\n');
  await reader.cancel();
  updates.close();
});

it("学号申请只刷新本场报名栏，拒收夹带隐私的消息，和同批入场合并", async () => {
  const { updates, read, reader } = await channel();
  const topic = "event.roster.changed";
  updates.receive(record(topic, { user_id: actor }));
  updates.receive(record(topic, { student_id: "S001" }));
  updates.receive(record(topic, { verified_pending_form: true }));
  updates.receive(record(topic, { event_id: randomUUID() }));
  updates.receive(record(topic, {}, randomUUID()));
  updates.receive(record("event.settings.changed"));
  expect(await read()).toBe('data: {"scope":"event"}\n\n');
  updates.receive(record(topic));
  expect(await read()).toBe('data: {"scope":"enrollment"}\n\n');
  updates.receive(record(topic));
  updates.receive(record("event.member.changed", { user_id: actor, state: "active" }));
  expect(await read()).toBe('data: {"scope":"enrollment"}\n\n');
  await reader.cancel();
  updates.close();
});

it.each(["职责撤回", "换号", "注销", "投递中断"])("%s 后已排队的变更也不再发送", async (reason) => {
  const { updates, access, reader } = await channel();
  updates.receive(record("event.duties.changed"));
  updates.receive(record("event.reports.changed"));
  updates.receive(record("event.roster.changed"));
  if (reason === "换号") access.user = randomUUID();
  if (reason === "注销") access.user = null;
  if (reason === "职责撤回") access.manager = false;
  if (reason === "投递中断") updates.close();
  expect((await reader.read()).done).toBe(true);
});

it("无变更时由心跳复核会话和权限", async () => {
  vi.useFakeTimers();
  const { access, reader, read } = await channel();
  await vi.advanceTimersByTimeAsync(8100);
  expect(await read()).toBe(": heartbeat\n\n");
  access.manager = false;
  await vi.advanceTimersByTimeAsync(8100);
  expect((await reader.read()).done).toBe(true);
});

it("每个宿主从当前流尾开始，断线时关闭旧订阅，重连不用过期游标", async () => {
  const feed = new UpdateFeed();
  const xrevrange = vi
    .fn()
    .mockResolvedValueOnce([["2-0", []]])
    .mockResolvedValueOnce([["5-0", []]]);
  const xread = vi
    .fn()
    .mockResolvedValueOnce([[EVENT_STREAM, [["3-0", record("event.settings.changed")]]]])
    .mockRejectedValueOnce(new Error("fixture"))
    .mockResolvedValueOnce(null);
  const source = streamReader(feed, { xrevrange, xread });
  const listener = vi.fn();
  feed.subscribe(id, listener);
  await source.read();
  expect(listener).toHaveBeenCalledWith({ scope: "event" });
  await expect(source.read()).rejects.toThrow("主办方更新通道断开");
  expect(feed.ready).toBe(false);
  expect(listener).toHaveBeenLastCalledWith(null);
  await source.read();
  expect(feed.ready).toBe(true);
  expect(xread.mock.calls.map((args) => args.at(-1))).toEqual(["2-0", "3-0", "5-0"]);
});
