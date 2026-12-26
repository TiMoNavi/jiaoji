import type { MaterialRuntime } from "./runtime";
import { and, eq, ne } from "drizzle-orm";
import { materials } from "../db";
import type { MaterialOwner } from "./types";
import { canRead } from "./metadata";
import { AppError } from "@jiaoji/server";

export const accountOf = async (runtime: MaterialRuntime, userId: string) => {
  const { identity } = runtime;
  return (await identity.cards({ ids: [userId] })).cards[0] ?? null;
};

export function predicate(id: string, userId: string) {
  return and(eq(materials.id, id), eq(materials.userId, userId), ne(materials.status, "withdrawn"));
}

export async function rowFor(
  runtime: MaterialRuntime,
  owner: MaterialOwner,
  id: string,
  ai = false,
) {
  const { db } = runtime;

  const [row] = await db.select().from(materials).where(predicate(id, owner.userId));
  if (!row || !canRead(row, owner, ai)) throw new AppError("not_found", "未找到材料");
  return row;
}
