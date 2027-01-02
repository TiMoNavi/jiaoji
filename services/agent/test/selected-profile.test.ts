import { randomUUID } from "node:crypto";
import { expect, it, beforeAll, afterAll, vi } from "vitest";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { materialList } from "@jiaoji/schema";
import { agentTool, createApp } from "@jiaoji/server";
import { conversationRoutes } from "../src/conversations";
import { createAgentStore } from "../src/store";
import { submitSession, reviewSession } from "../src/session";
import { interviewMaterial, type ProfileSelection } from "../src/interview-materials";
import type { TurnRuntime } from "../src/turn";
import { createConversations } from "../src/public";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

function interview() {
  const id = randomUUID();
  const userId = randomUUID();
  const selected = { id: randomUUID(), admission_id: randomUUID(), ended: false };
  const check = vi.fn<ProfileSelection["interviewSelection"]>(async ({ event_id, user_id }) => ({
    material_ids: [],
    event: event_id === selected.id && user_id === userId ? selected : null,
  }));
  const profiles = { interviewSelection: check };
  const session = {
    id,
    userId,
    store: createAgentStore(db),
    account: async () => userId,
    profiles,
  };
  const chosen = { ...session, expectedEventId: selected.id };
  const routes = conversationRoutes(
    { store: session.store } as TurnRuntime,
    session.account,
    undefined,
    undefined,
    profiles,
  );
  const { app } = createApp([routes]);
  const access = () => app.request("/api/conversations/" + id + "/access");
  const find = () => session.store.find(userId, id, "profile");
  return { session, chosen, selected, check, access, find };
}

it("通用访谈保持无场次，读取权限时不暴露材料，不能把旧对话改绑活动", async () => {
  const { session, chosen, access, check, find } = interview();
  await submitSession(session, "profile");
  expect((await find())?.eventId).toBeNull();
  expect(await (await access()).json()).toEqual({
    user_id: session.userId,
    event_id: null,
    module: "profile",
    reviewable: true,
  });
  expect(check).not.toHaveBeenCalled();
  await expect(submitSession(chosen, "profile")).rejects.toMatchObject({ code: "forbidden" });
  expect((await find())?.eventId).toBeNull();
});

it("新访谈按本人活动保存，省略模块续聊仍复核原入场，结束后可完善通用画像", async () => {
  const { session, chosen, access, find, selected, check } = interview();
  const initial = await submitSession(chosen, "profile");
  expect((await find())?.eventId).toBe(selected.id);
  expect(check).toHaveBeenCalledWith({ user_id: session.userId, event_id: selected.id });
  const expected = {
    user_id: session.userId,
    event_id: selected.id,
    module: "profile",
    reviewable: true,
  };
  expect(await (await access()).json()).toEqual(expected);
  await initial.recheck!();
  await submitSession(session);
  selected.ended = true;
  await submitSession(chosen, "profile");
  expect(await (await reviewSession(session))?.access()).toEqual(expected);
  const other = { ...session, expectedEventId: randomUUID() };
  await expect(submitSession(other, "profile")).rejects.toMatchObject({ code: "forbidden" });
  await expect(submitSession(other)).rejects.toMatchObject({ code: "forbidden" });
  expect((await find())?.eventId).toBe(selected.id);
});

it("未授权或核验失败不创建，复入和删除活动不能把此前受限记录变成通用访问", async () => {
  const { session, chosen, check, access, find, selected } = interview();
  check.mockResolvedValueOnce({ material_ids: [] });
  await expect(submitSession(chosen, "profile")).rejects.toMatchObject({ code: "forbidden" });
  expect(await find()).toBeNull();
  check.mockRejectedValueOnce(new Error("模拟服务超时"));
  await expect(submitSession(chosen, "profile")).rejects.toMatchObject({ code: "unavailable" });
  expect(await find()).toBeNull();
  const active = await submitSession(chosen, "profile");
  const old = selected.admission_id;
  selected.admission_id = randomUUID();
  await expect(active.recheck!()).rejects.toMatchObject({ code: "forbidden" });
  await expect(submitSession(session)).rejects.toMatchObject({ code: "forbidden" });
  expect((await access()).status).toBe(403);
  selected.admission_id = old;
  await createConversations(db).unbindEvent(selected.id);
  expect((await access()).status).toBe(403);
  await expect(submitSession(session)).rejects.toMatchObject({ code: "forbidden" });
});

it("所选材料的前后两次复验必须使用访谈原场，返回其他场次不能继续读取", async () => {
  const { session, chosen, selected, check } = interview();
  await submitSession(chosen, "profile");
  const receive = vi.fn(async () => ({ items: [] }));
  const tool = agentTool(materialList, receive);
  const read = () =>
    interviewMaterial(
      { profiles: session.profiles, store: session.store, exposed: [tool] },
      tool,
      { userId: session.userId, conversationId: session.id, turn: 1 },
      {},
      { emitUi: async () => randomUUID() },
      async () => true,
    );
  check.mockClear();
  await expect(read()).resolves.toEqual({ items: [] });
  const query = { user_id: session.userId, event_id: selected.id };
  expect(check.mock.calls).toEqual([[query], [query]]);
  check.mockResolvedValueOnce({ material_ids: [], event: { ...selected, id: randomUUID() } });
  await expect(read()).rejects.toThrow("访谈材料不可用");
  expect(receive).toHaveBeenCalledTimes(1);
  receive.mockImplementationOnce(async () => {
    check.mockResolvedValueOnce({ material_ids: [], event: null });
    return { items: [] };
  });
  await expect(read()).rejects.toThrow("访谈材料不可用");
  expect(receive).toHaveBeenCalledTimes(2);
});
