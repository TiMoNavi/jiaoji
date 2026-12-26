import type { MaterialOwner, MaterialStatus, Row, Transaction } from "./types";
import { outbox } from "@jiaoji/db";
import { DOMAIN_EVENTS } from "@jiaoji/schema";
import type { MaterialRuntime } from "./runtime";
import { materialChunks, materialRedactions, materials } from "../db";
import { accountOf, predicate } from "./account";
import { AppError } from "@jiaoji/server";
import { and, count, eq, ne, sql } from "drizzle-orm";
import { MAX_MATERIALS } from "../files";

export function statusEvent(
  tx: Transaction,
  row: Pick<Row, "id" | "userId">,
  status: MaterialStatus,
) {
  const topic = "material.status.changed";
  return tx.insert(outbox).values({
    topic,
    key: row.id,
    payload: DOMAIN_EVENTS[topic].parse({ material_id: row.id, user_id: row.userId, status }),
  });
}

export async function addMaterial(
  runtime: MaterialRuntime,
  owner: MaterialOwner,
  value: Omit<typeof materials.$inferInsert, "userId">,
) {
  const { db } = runtime;

  // 账号归 identity，先问清楚再开事务
  const user = await accountOf(runtime, owner.userId);
  if (user?.status !== "active" || user.ageBand === "under14") {
    throw new AppError("forbidden", "当前账号无法提交材料");
  }
  return db.transaction(async (tx) => {
    // 同一个人的配额检查排队。用材料库自己的锁，不锁别的服务的账号行
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`material:${owner.userId}`}, 0))`,
    );
    const active = and(eq(materials.userId, owner.userId), ne(materials.status, "withdrawn"));
    if (value.url) {
      const [existing] = await tx
        .select()
        .from(materials)
        .where(and(active, eq(materials.url, value.url)))
        .limit(1);
      if (existing) return existing;
    }
    const [total] = await tx.select({ count: count() }).from(materials).where(active);
    if ((total?.count ?? 0) >= MAX_MATERIALS)
      throw new AppError("rate_limited", "每人最多提交 20 份材料");
    const [row] = await tx
      .insert(materials)
      .values({ ...value, userId: owner.userId })
      .returning();
    if (!row) throw new Error("材料创建失败");
    await statusEvent(tx, row, "uploaded");
    return row;
  });
}

export async function setStatus(runtime: MaterialRuntime, row: Row, status: MaterialStatus) {
  const { db } = runtime;

  await db.transaction(async (tx) => {
    const [changed] = await tx
      .update(materials)
      .set({ status })
      .where(and(predicate(row.id, row.userId), ne(materials.status, status)))
      .returning();
    if (changed) await statusEvent(tx, changed, status);
  });
}

export async function withdraw(runtime: MaterialRuntime, owner: MaterialOwner, id: string) {
  const { db, deps } = runtime;

  await db.transaction(async (tx) => {
    const [row] = await tx
      .update(materials)
      .set({ status: "withdrawn", withdrawnAt: new Date() })
      .where(predicate(id, owner.userId))
      .returning();
    if (!row) throw new AppError("not_found", "未找到材料");
    await tx.delete(materialChunks).where(eq(materialChunks.materialId, id));
    await tx.delete(materialRedactions).where(eq(materialRedactions.materialId, id));
    await statusEvent(tx, row, "withdrawn");
  });
  await deps.enqueue({ id });
}
