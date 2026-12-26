import type { Db } from "@jiaoji/db";
import { eq } from "drizzle-orm";
import { users } from "../db";

// 还没有授权记录时没有同意行可锁。默认授权、本人选择和账号变更都先锁同一账号行。
export async function lockedAccount(tx: Pick<Db, "select">, userId: string) {
  const [account] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
  return account;
}
