import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createTestDb } from "@jiaoji/db/testing";
import type { Db } from "@jiaoji/db";
import { CompetitionEntry, OwnedEvent, type ActivityPresetStatus } from "@jiaoji/schema";
import { admin, owner, phaseServer } from "./fixtures/phase-app";
import { riverStudio, times } from "./fixtures/phase-samples";
import { events } from "../src/db";

const empty: ActivityPresetStatus = { created: false, activities: [], issues: [] };
const activities = {
  applyPreset: vi.fn(async () => empty),
  presetStatus: vi.fn(async () => empty),
  copyConfiguration: vi.fn(async () => empty),
};
let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let server: ReturnType<typeof phaseServer>;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
  server = phaseServer(db, () => new Date(times.before), {
    activities,
    rosters: {
      enrollment: async () => ({ configured: false, admits: false, ready: false }),
      copyRegistrationForm: async () => ({}),
    },
  });
}, 60000);
beforeEach(() => vi.clearAllMocks());
afterAll(async () => memory?.pg.close());

function competition(competition_entry?: CompetitionEntry) {
  return {
    ...riverStudio,
    template_id: "hackathon" as const,
    request_id: randomUUID(),
    competition_entry,
  };
}

async function created(input: ReturnType<typeof competition>) {
  const response = await server.call(owner, "POST", "", input);
  expect(response.status).toBe(201);
  return OwnedEvent.parse(await response.json());
}

it.each(CompetitionEntry.options)(
  "选 %s 建场、核对、发布和复制时保留原来的参赛选择",
  async (entry) => {
    const source = await created(competition(entry));
    expect(source.info.competition_entry).toBe(entry);
    const setup = {
      event_id: source.id,
      user_id: owner,
      template_id: "hackathon",
      competition_entry: entry,
    };
    expect(activities.applyPreset).toHaveBeenCalledWith(setup);
    await server.service.setup(owner, source.id);
    expect(activities.presetStatus).toHaveBeenCalledWith(setup);
    await server.service.publish(owner, source.id);
    const path = source.id + "/duplicate?request_id=" + randomUUID();
    const copy = OwnedEvent.parse(await (await server.call(owner, "POST", path)).json());
    expect(copy.info).toMatchObject({ competition_entry: entry, starts_at: null, ends_at: null });
    expect(activities.copyConfiguration).toHaveBeenCalledWith({
      ...setup,
      event_id: copy.id,
      source_event_id: source.id,
    });
    expect(activities.applyPreset).toHaveBeenCalledTimes(1);
  },
);

it("原单重试、恢复中断的草稿都使用首次选择，不能换个选项重用操作编号", async () => {
  const input = competition("either");
  activities.applyPreset.mockRejectedValueOnce(new Error("临时不可用"));
  expect((await server.call(owner, "POST", "", input)).status).toBe(503);
  const draft = (await db.select().from(events)).find(
    (row) => row.setupRequest === input.request_id,
  )!;
  expect(draft.setupPending).toBe(true);
  for (const competition_entry of ["individual", undefined]) {
    const result = await server.call(owner, "POST", "", { ...input, competition_entry });
    expect(result.status).toBe(409);
  }
  expect((await server.call(owner, "POST", draft.id + "/setup/resume")).status).toBe(200);
  expect((await created(input)).id).toBe(draft.id);
  expect(activities.applyPreset).toHaveBeenCalledTimes(2);
  const setup = {
    event_id: draft.id,
    user_id: owner,
    template_id: "hackathon",
    competition_entry: "either",
  };
  expect(activities.presetStatus).toHaveBeenCalledWith(setup);
  expect(activities.applyPreset).toHaveBeenLastCalledWith(setup);
});

it.each([undefined, "individual"] as const)(
  "已有场次的最初选择 %s 不能靠改资料覆盖，旧场不补默认",
  async (entry) => {
    const { id } = await created(competition(entry));
    for (const who of [owner, admin]) {
      const response = await server.call(who, "PATCH", id, {
        competition_entry: "team",
        title: "改名",
      });
      expect(response.status).toBe(409);
    }
    const original = await server.service.get(owner, id);
    expect(original.info.title).toBe(riverStudio.title);
    expect(original.info.competition_entry).toBe(entry);
    await server.service.publish(owner, id);
    await expect(
      server.service.update(owner, id, { competition_entry: "either" }),
    ).rejects.toMatchObject({ code: "conflict" });
    const edited = await server.service.update(admin, id, {
      title: "新名字",
      ...(entry && { competition_entry: entry }),
    });
    expect(edited.info.competition_entry).toBe(entry);
    if (!entry)
      expect(activities.applyPreset).toHaveBeenCalledWith({
        event_id: id,
        user_id: owner,
        template_id: "hackathon",
      });
  },
);

it("没有参赛选项的模板和旧式无模板入口都不能保存无效的参赛选择", async () => {
  for (const extra of [{}, { template_id: "casual", request_id: randomUUID() }]) {
    const response = await server.call(owner, "POST", "", {
      ...extra,
      competition_entry: "either",
    });
    expect(response.status).toBe(422);
  }
  expect(activities.applyPreset).not.toHaveBeenCalled();
});
