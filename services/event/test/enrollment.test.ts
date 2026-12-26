import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { afterAll, beforeAll, it, expect, vi } from "vitest";
import { createEventApi } from "../src/public";
import { owner, phaseServer } from "./fixtures/phase-app";
import { riverStudio, times } from "./fixtures/phase-samples";

let memory: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => {
  memory = await createTestDb();
}, 60_000);
afterAll(async () => memory?.pg.close());

const valid = { configured: true, admits: true, ready: true };

function studio() {
  let time = Date.parse(times.before);
  const enrollment = vi.fn(async () => valid);
  let pending = 0;
  const server = phaseServer(memory.db as unknown as Db, () => new Date(time), {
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
