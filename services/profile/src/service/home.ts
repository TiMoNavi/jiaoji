import type { Db } from "@jiaoji/db";
import type { InternalApi, PROFILE_INTERNAL } from "@jiaoji/schema";
import { and, eq, ne, notInArray } from "drizzle-orm";
import { builderSessions, facts } from "../db";
import { publicationStatus } from "./publication-status";

type Home = InternalApi<typeof PROFILE_INTERNAL>["home"];

/** 仅看实际填写的内容；打开编辑器时自动出现的联系入口不是一份草稿。 */
export async function profileHome(db: Db, userId: string): ReturnType<Home> {
  if ((await publicationStatus(db, userId))?.pubNo) return { state: "published" };
  const [row] = await db
    .select({ id: facts.id })
    .from(facts)
    .where(
      and(
        eq(facts.userId, userId),
        ne(facts.status, "withdrawn"),
        ne(facts.role, "seek"),
        notInArray(facts.blockType, ["seeking", "contact"]),
      ),
    )
    .limit(1);
  if (row) return { state: "draft" };
  const [session] = await db
    .select({ step: builderSessions.firstStep })
    .from(builderSessions)
    .where(eq(builderSessions.userId, userId));
  const started = session?.step?.displayName || session?.step?.materialIds.length;
  return { state: started ? "draft" : "empty" };
}
