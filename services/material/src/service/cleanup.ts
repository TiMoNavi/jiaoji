import type { MaterialRuntime } from "./runtime";
import type { Row } from "./types";
import { media } from "../db";
import { eq } from "drizzle-orm";
import { z } from "zod";

export async function removeWithdrawn(runtime: MaterialRuntime, id: string, row: Row) {
  const { db, storage } = runtime;

  const files = await db.select().from(media).where(eq(media.materialId, id));
  if (row.storageKey) await storage.delete(row.storageKey);
  for (const file of files) {
    const variants = z.object({ keys: z.array(z.string()).optional() }).parse(file.variants);
    for (const key of variants.keys ?? []) {
      if (key.startsWith(`media/${id}/`)) await storage.delete(key);
    }
  }
  await db.delete(media).where(eq(media.materialId, id));
}
