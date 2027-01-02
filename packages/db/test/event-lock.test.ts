import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { it, expect } from "vitest";
import { lockEvent } from "../src";

it("场次锁与旧进程使用同一把事务锁，统一 UUID 大小写且不拼接编号", async () => {
  const seen: SQL[] = [];
  const tx = { execute: async (sql: SQL) => seen.push(sql) };
  const key = "AAA420D2-FA2A-4F07-AC20-163E598CF38F";
  for (const id of [key, key.toLowerCase()]) {
    await lockEvent(tx as unknown as Parameters<typeof lockEvent>[0], id);
  }
  expect(seen).toHaveLength(2);
  for (const query of seen) {
    expect(new PgDialect().sqlToQuery(query)).toMatchObject({
      sql: "select pg_advisory_xact_lock(hashtext($1))",
      params: [key.toLowerCase()],
    });
  }
});
