import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { EVENT_INTERNAL } from "@jiaoji/schema";
import { afterAll, beforeAll, it, expect, vi } from "vitest";
import { createEventApi, eraseEventContent } from "../src/public";
import { admin, owner, phaseServer } from "./fixtures/phase-app";
import { riverStudio, times } from "./fixtures/phase-samples";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

const valid = { configured: true, admits: true, ready: true };

function studio() {
  let time = Date.parse(times.before);
  const enrollment = vi.fn(async () => valid);
  let pending = 0;
  const server = phaseServer(db, () => new Date(time), {
    rosters: { enrollment },
    counts: async ({ event_ids }) => ({
      items: event_ids.map((event_id) => ({ event_id, active: 1, pending })),
    }),
  });
  const { service } = server;
  return {
    api: createEventApi(service),
    enrollment,
    service,
    wait: (ms: number) => {
      time += ms;
    },
    setPending: (n: number) => {
      pending = n;
    },
    create: (join_policy: "open" | "roster" | "approval" = "roster") =>
      service.create(owner, { ...riverStudio, join_policy }),
    publish: (id: string) => service.publish(owner, id),
    switchToRoster: (id: string) => service.update(owner, id, { join_policy: "roster" }),
  };
}

it("仅名单可先建草稿，没导入或没有可用核验方式时不能发邀请", async () => {
  const { enrollment, create, publish, api } = studio();
  const { id } = await create();
  const input = { event_id: id };
  expect((await api.brief(input)).event).toMatchObject({ status: "draft", join_policy: "roster" });
  for (const configured of [false, true]) {
    enrollment.mockResolvedValueOnce({ ...valid, configured, ready: false });
    await expect(publish(id)).rejects.toMatchObject({ code: "conflict" });
  }
  expect((await publish(id)).code).toBeTruthy();
  expect((await api.brief(input)).event).toMatchObject({
    status: "published",
    join_policy: "roster",
  });
  expect(enrollment).toHaveBeenCalledTimes(3);
});

it("仅填资料不能切仅名单，失败保留原设置", async () => {
  const { enrollment, create, switchToRoster, service, publish } = studio();
  const { id } = await create("open");
  enrollment.mockResolvedValue({ ...valid, admits: false });
  await expect(switchToRoster(id)).rejects.toMatchObject({ code: "conflict" });
  await publish(id);
  await expect(switchToRoster(id)).rejects.toMatchObject({ code: "conflict" });
  expect((await service.get(owner, id)).join_policy).toBe("open");
});

it("已发活动须先处理待审，入场规则变更前要查名单是否仍就绪", async () => {
  const { create, publish, switchToRoster, setPending, enrollment } = studio();
  const { id } = await create("approval");
  await publish(id);
  setPending(1);
  await expect(switchToRoster(id)).rejects.toMatchObject({ code: "conflict" });
  setPending(0);
  enrollment.mockResolvedValueOnce({ ...valid, ready: false });
  await expect(switchToRoster(id)).rejects.toMatchObject({ code: "conflict" });
  expect((await switchToRoster(id)).join_policy).toBe("roster");
});

it("名单修改不能与发布互相越过，失联后可恢复，旧编号不能解开新操作", async () => {
  const { api, create, publish, wait } = studio();
  const { id: event_id } = await create();
  const first = await api.beginRosterChange({ event_id });
  await expect(api.beginRosterChange({ event_id })).rejects.toMatchObject({ code: "conflict" });
  await expect(publish(event_id)).rejects.toMatchObject({ code: "conflict" });
  wait(60_001);
  const next = await api.beginRosterChange({ event_id });
  await api.finishRosterChange({ event_id, token: first.token });
  await expect(publish(event_id)).rejects.toMatchObject({ code: "conflict" });
  for (let i = 0; i < 2; i++) await api.finishRosterChange({ event_id, token: next.token });
  expect((await publish(event_id)).status).toBe("published");
});

it("查完名单到提交之间用途有变，旧回复不可用", async () => {
  const { api, enrollment, create, publish } = studio();
  const { id: event_id } = await create();
  enrollment.mockImplementationOnce(async () => {
    const { token } = await api.beginRosterChange({ event_id });
    await api.finishRosterChange({ event_id, token });
    return valid;
  });
  await expect(publish(event_id)).rejects.toMatchObject({ code: "conflict" });
  expect((await publish(event_id)).status).toBe("published");
});

it("名单服务暂不可用时仅名单不发布，其他活动照常", async () => {
  const { create, enrollment, publish } = studio();
  enrollment.mockRejectedValue(new Error("lost connection"));
  await expect(publish((await create()).id)).rejects.toMatchObject({ code: "unavailable" });
  expect((await publish((await create("open")).id)).status).toBe("published");
});

it("申请还在途时不切仅名单。完成后重查待审，不让老请求越过入口", async () => {
  const { api, create, publish, switchToRoster, setPending } = studio();
  const { id } = await create("approval");
  const code = (await publish(id)).code!;
  const { token, event } = await api.beginJoin({ invite_code: code });
  expect(event?.id).toBe(id);
  await expect(switchToRoster(id)).rejects.toMatchObject({ code: "conflict" });
  setPending(1);
  await api.finishJoin({ token });
  await expect(switchToRoster(id)).rejects.toMatchObject({ code: "conflict" });
  setPending(0);
  expect((await switchToRoster(id)).join_policy).toBe("roster");
});

it("核验期间完成的新报名也会使本次切换失效，过期占用自行恢复", async () => {
  const { api, create, publish, switchToRoster, enrollment, wait } = studio();
  const { id } = await create("approval");
  const invite_code = (await publish(id)).code!;
  enrollment.mockImplementationOnce(async () => {
    const { token } = await api.beginJoin({ invite_code });
    await api.finishJoin({ token });
    return valid;
  });
  await expect(switchToRoster(id)).rejects.toMatchObject({ code: "conflict" });
  await api.beginJoin({ invite_code });
  await expect(switchToRoster(id)).rejects.toMatchObject({ code: "conflict" });
  wait(60_001);
  expect((await switchToRoster(id)).join_policy).toBe("roster");
});

it("创建者注销后按码、按场次、名单核验和报名占用都须停止新入场，普通暂停可恢复", async () => {
  const { create, publish, api, service } = studio();
  const { id } = await create("approval");
  const code = (await publish(id)).code!;
  const read = async () =>
    EVENT_INTERNAL.gates.output.parse(await api.gates({ event_ids: [id] })).events[0];
  await service.update(admin, id, { registration_paused: true });
  expect(await read()).not.toMatchObject({ admissions_closed: true });
  await service.update(admin, id, { registration_paused: false });
  await eraseEventContent(db, null, admin);
  expect(await read()).toMatchObject({ registration_paused: false });
  await eraseEventContent(db, null, owner);
  await eraseEventContent(db, null, owner);
  const closed = { id, registration_paused: true, admissions_closed: true };
  expect(await read()).toMatchObject(closed);
  expect((await api.gates({ invite_code: code })).events[0]).toMatchObject(closed);
  const { token, event } = EVENT_INTERNAL.beginJoin.output.parse(
    await api.beginJoin({ invite_code: code }),
  );
  expect(event).toMatchObject(closed);
  await api.finishJoin({ token });
  const byId = EVENT_INTERNAL.brief.output.parse(await api.brief({ event_id: id }));
  expect(byId.event).toMatchObject({ id, admissions_closed: true });
  expect((await api.brief({ invite_code: code })).event).toMatchObject({
    id,
    admissions_closed: true,
  });
  const invite = (await api.invite({ code })).invite;
  expect(invite).toMatchObject({ registration: "paused" });
  expect(invite?.settings).not.toHaveProperty("admissions_closed");
});

it("创建者注销后仍能改公告，管理员不能重开报名或改直进放行待审", async () => {
  const { create, publish, service } = studio();
  const { id } = await create("approval");
  await publish(id);
  await eraseEventContent(db, null, owner);
  const closed = { code: "conflict", message: expect.stringContaining("停止") };
  await expect(service.update(admin, id, { registration_paused: false })).rejects.toMatchObject(
    closed,
  );
  await expect(service.update(admin, id, { join_policy: "open" })).rejects.toMatchObject(closed);
  const updated = await service.update(admin, id, {
    announcement: "改在河岸集合",
    settings: { album: { enabled: false } },
  });
  expect(updated).toMatchObject({
    announcement: "改在河岸集合",
    registration_paused: true,
    join_policy: "approval",
  });
  expect(updated.settings).not.toHaveProperty("admissions_closed");
  await expect(service.update(admin, id, { registration_paused: false })).rejects.toMatchObject(
    closed,
  );
});

it("名单和报名表复核旧暂停与未送达的注销，不牵连清理和导出", async () => {
  const creator = {
    id: owner,
    status: "active",
    displayName: "纸艺主办",
    handle: null,
    avatarUpdatedAt: null,
  };
  const cards = vi.fn(
    async (ids: string[]) => new Map(ids.includes(owner) ? [[owner, creator]] : []),
  );
  const { service } = phaseServer(db, () => new Date(times.before), { cards });
  const api = createEventApi(service);
  const { id } = await service.create(owner, { ...riverStudio, join_policy: "approval" });
  const { code } = await service.publish(owner, id);
  const lookup = (query: { event_id?: string; invite_code?: string }) =>
    api.brief(EVENT_INTERNAL.brief.input.parse({ ...query, admission: true }));
  expect((await lookup({ event_id: id })).event).not.toMatchObject({ admissions_closed: true });
  creator.status = "deleting";
  expect((await lookup({ invite_code: code! })).event).toMatchObject({ admissions_closed: true });
  await service.update(admin, id, { registration_paused: true });
  expect((await lookup({ event_id: id })).event).toMatchObject({ admissions_closed: true });
  cards
    .mockClear()
    .mockResolvedValueOnce(new Map())
    .mockRejectedValue(new Error("模拟账号状态不可用"));
  expect((await api.brief({ event_id: id })).event).toMatchObject({ id });
  expect(cards).not.toHaveBeenCalled();
  await expect(lookup({ event_id: id })).rejects.toMatchObject({ code: "unavailable" });
  await expect(lookup({ invite_code: code! })).rejects.toMatchObject({ code: "unavailable" });
  await eraseEventContent(db, null, owner);
  expect((await lookup({ event_id: id })).event).toMatchObject({ admissions_closed: true });
  expect(cards).toHaveBeenCalledTimes(2);
});
