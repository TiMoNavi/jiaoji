import { and, eq } from "drizzle-orm";
import { eventPosts, eventPostImages, eventPostReports } from "../db";
import type { PostTransaction } from "./types";

/** 在宿主设置事务内先取所有对象键，含尚未发出的图。提交后才触碰对象存储。 */
export async function removeInstancePosts(
  tx: PostTransaction,
  eventId: string,
  instanceId: string,
) {
  const images = await tx
    .delete(eventPostImages)
    .where(and(eq(eventPostImages.eventId, eventId), eq(eventPostImages.instanceId, instanceId)))
    .returning({ key: eventPostImages.storageKey });
  await tx
    .delete(eventPostReports)
    .where(and(eq(eventPostReports.eventId, eventId), eq(eventPostReports.instanceId, instanceId)));
  await tx
    .delete(eventPosts)
    .where(and(eq(eventPosts.eventId, eventId), eq(eventPosts.instanceId, instanceId)));
  return images.map((image) => image.key);
}
