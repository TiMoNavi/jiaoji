import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newFactId } from "@jiaoji/schema";
import { contactGrants } from "@jiaoji/contact/db";
import { createTestDb } from "@jiaoji/db/testing";
import { users } from "@jiaoji/identity/db";
import { facts } from "@jiaoji/profile/db";

type TestDb = Awaited<ReturnType<typeof createTestDb>>;

describe("基线迁移", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
  }, 60_000);
  afterAll(async () => {
    await t?.pg.close();
  });

  it("在空库上执行成功，建出全部基线表", async () => {
    const r = await t.pg.query<{ table_name: string }>(
      "SELECT table_schema || '.' || table_name AS table_name FROM information_schema.tables ORDER BY 1",
    );
    const tables = r.rows.map((x) => x.table_name);
    for (const name of [
      "identity.users",
      "identity.identities",
      "identity.consents",
      "profile.facts",
      "profile.fact_revisions",
      "profile.layouts",
      "profile.publications",
      "profile.profile_heads",
      "material.materials",
      "material.material_chunks",
      "material.material_redactions",
      "material.link_snapshots",
      "material.media",
      "contact.contact_channels",
      "contact.contact_grants",
      "contact.contact_access_log",
      "agent.conversations",
      "agent.messages",
      "agent.agent_runs",
      "agent.tool_calls",
      "shared.outbox",
    ]) {
      expect(tables).toContain(name);
    }
  });

  it("没有跨服务 schema 的外键", async () => {
    const r = await t.pg.query<{ source: string; target: string }>(
      `SELECT n.nspname AS source, fn.nspname AS target
       FROM pg_constraint c
       JOIN pg_class rel ON rel.oid = c.conrelid JOIN pg_namespace n ON n.oid = rel.relnamespace
       JOIN pg_class f ON f.oid = c.confrelid JOIN pg_namespace fn ON fn.oid = f.relnamespace
       WHERE c.contype = 'f'`,
    );
    expect(r.rows.length).toBeGreaterThan(0);
    expect(r.rows.filter((row) => row.source !== row.target)).toEqual([]);
  });

  it("启用了 citext 和 vector 扩展", async () => {
    const r = await t.pg.query<{ extname: string }>("SELECT extname FROM pg_extension");
    const exts = r.rows.map((x) => x.extname);
    expect(exts).toContain("citext");
    expect(exts).toContain("vector");
  });

  it("handle 大小写不敏感地唯一", async () => {
    await t.db.insert(users).values({ displayName: "甲", handle: "amber-7k2q" });
    await expect(
      t.db.insert(users).values({ displayName: "乙", handle: "Amber-7K2Q" }),
    ).rejects.toThrow();
  });

  it("事实：默认受众和 AI 用途符合 08 第 1.2 节，ID 格式受约束", async () => {
    const [u] = await t.db.insert(users).values({ displayName: "丙" }).returning();
    const id = newFactId();
    const [f] = await t.db
      .insert(facts)
      .values({
        id,
        userId: u!.id,
        role: "offer",
        blockType: "offers",
        text: "能帮你对接 B 站美食区 UP 主",
        sourceKind: "interview",
      })
      .returning();
    expect(f!.audience).toBe("public");
    expect(f!.aiUse).toEqual(["build", "match_rank", "match_cite"]);
    expect(f!.status).toBe("draft");

    await expect(
      t.db.insert(facts).values({
        id: "bad-id",
        userId: u!.id,
        role: "offer",
        blockType: "offers",
        text: "x",
        sourceKind: "interview",
      }),
    ).rejects.toThrow();
    await expect(
      t.db.insert(facts).values({
        id: newFactId(),
        userId: u!.id,
        role: "offer",
        blockType: "offers",
        text: "x",
        sourceKind: "interview",
        aiUse: ["build", "sell_to_ads"],
      }),
    ).rejects.toThrow();
  });

  it("联系方式表没有 ai_use 列", async () => {
    const r = await t.pg.query<{ column_name: string }>(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'contact_channels'",
    );
    expect(r.rows.map((x) => x.column_name)).not.toContain("ai_use");
  });

  it("同一对人只能有一条进行中的联系授权（无论方向）", async () => {
    const [a] = await t.db.insert(users).values({ displayName: "A" }).returning();
    const [b] = await t.db.insert(users).values({ displayName: "B" }).returning();
    await t.db
      .insert(contactGrants)
      .values({ requesterId: a!.id, targetId: b!.id, via: "request", status: "pending" });
    await expect(
      t.db
        .insert(contactGrants)
        .values({ requesterId: b!.id, targetId: a!.id, via: "request", status: "pending" }),
    ).rejects.toThrow();
    await t.db.execute(sql`UPDATE contact.contact_grants SET status = 'ignored'`);
    await t.db
      .insert(contactGrants)
      .values({ requesterId: b!.id, targetId: a!.id, via: "qr_mutual", status: "accepted" });
  });
});
