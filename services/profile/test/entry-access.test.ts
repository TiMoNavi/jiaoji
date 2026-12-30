import { ProfileFirstStep } from "@jiaoji/schema";
import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { academic, casual, interviewEvents, paper } from "./interview-events";

let storage: Awaited<ReturnType<typeof createTestDb>>;
let room: ReturnType<typeof interviewEvents>;
beforeAll(async () => {
  storage = await createTestDb();
}, 60_000);
beforeEach(() => {
  room = interviewEvents(storage.db as unknown as Db);
});
afterAll(async () => storage?.pg.close());

function closeProfile() {
  Object.assign(room.entries.get(academic)!, { entrances: { profile: false } });
}

const selection = () => room.api.interviewSelection({ user_id: room.user, event_id: academic });
const blocked = { code: "forbidden" };

it("仅关闭本场画像入口，旧链接和访谈都不能再调用，通用画像和另一场照常", async () => {
  await room.service.bindEvent(room.user, academic);
  closeProfile();
  for (const path of ["draft", "first-step", "preview?view=event&version=draft"]) {
    const query = path.includes("?") ? "&" : "?";
    const response = await room.send(path + query + "event_id=" + academic);
    expect(response.status).toBe(403);
    expect(await response.text()).not.toContain("entrances");
  }
  const body = { material_ids: [], draft_version: 0 };
  expect((await room.send("first-step?event_id=" + academic, "PUT", body)).status).toBe(403);
  expect((await room.send("publish?event_id=" + academic, "POST", {})).status).toBe(403);
  await expect(room.tool(academic, "profile_get_context")).rejects.toMatchObject(blocked);
  expect(await selection()).toEqual({ event: null, material_ids: [] });
  expect(room.eventContext).not.toHaveBeenCalled();
  expect(await room.read("draft")).toMatchObject({ event: null });
  expect((await room.draft(casual)).event?.id).toBe(casual);
});

it("只关找人不影响本场发布，关闭本场画像也不会撤掉已有的个人主页", async () => {
  Object.assign(room.entries.get(academic)!, { entrances: { people: false } });
  const step = await room.draft(academic);
  const saved = ProfileFirstStep.parse(
    await room.read("first-step?event_id=" + academic, "PUT", {
      material_ids: [paper],
      draft_version: step.draft_version,
      interest: "研究手工纸桥",
    }),
  );
  await room.read("facts/confirm?event_id=" + academic, "POST", { facts: [saved.interest!.id] });
  expect(await selection()).toMatchObject({ event: { id: academic }, material_ids: [paper] });
  await room.read("publish?event_id=" + academic, "POST", {
    request_id: randomUUID(),
    draft_version: (await room.draft(academic)).draft_version,
    public_page: true,
  });
  closeProfile();
  expect((await room.service.published(room.user))?.lens).toBe("academic");
  expect(await selection()).toEqual({ event: null, material_ids: [] });
  expect(await room.api.interviewSelection({ user_id: room.user })).toEqual({
    material_ids: [paper],
  });
});

it("取活动详情时中途关闭，或再使用旧场次服务，都不能继续访谈", async () => {
  const selected = await room.service.forEvent(room.user, academic);
  room.eventContext.mockImplementationOnce(async (id) => {
    closeProfile();
    return room.contexts.get(id) ?? null;
  });
  expect((await room.send("draft?event_id=" + academic)).status).toBe(403);
  await expect(selected.view(room.user)).rejects.toMatchObject(blocked);
});

it("取资料期间关闭或更换入场编号，旧对话不带回本场资料", async () => {
  const event = { ...room.entries.get(academic)! };
  const standing = { role: "member" as const, participant: true, onsite: false, event };
  room.signups.standing.mockResolvedValueOnce({ standing });
  room.entries.get(academic)!.admission_id = randomUUID();
  expect(await selection()).toEqual({ event: null, material_ids: [] });
  room.signups.standing.mockResolvedValueOnce({ standing });
  closeProfile();
  expect(await selection()).toEqual({ event: null, material_ids: [] });
});
