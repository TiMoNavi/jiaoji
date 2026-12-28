import type { Db } from "@jiaoji/db";
import { afterAll, beforeAll, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { createTestDb } from "@jiaoji/db/testing";
import { createOnboarding } from "../src/public";

let database: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => {
  database = await createTestDb();
}, 60_000);
afterAll(async () => database?.pg.close());

it("资料写入前去掉联系方式，换人后读不到上一位的信息", async () => {
  const service = createOnboarding(database.db as unknown as Db);
  const owner = randomUUID();
  const data = {
    name: "小禾",
    role: "设计",
    skills: ["字体设计"],
    interests: ["纸艺"],
    material: "来信 demo@example.com",
  };
  const saved = await service.save(owner, data, new Date("2026-12-20T12:00:00Z"));
  expect(saved.profile.material).not.toContain("demo@example.com");
  expect(saved.profile.name).toEqual(data.name);
  expect(await service.get(owner)).toEqual(saved);
  expect(await service.get(randomUUID())).toEqual({ profile: null, updated_at: null });
}, 30000);
