import type { Db } from "@jiaoji/db";
import { AppError } from "@jiaoji/server";
import { and, eq, inArray } from "drizzle-orm";
import { profileMedia } from "./db";
import type { FileApi } from "./operations";

const missing = () => new AppError("not_found", "未找到这张照片，请重新选择");

async function checkPhotos(db: Db, { user_id, items }: Parameters<FileApi["checkPhotos"]>[0]) {
  if (!items.length) return {};
  const ids = items.map((item) => item.id.toLowerCase());
  const rows = await db
    .select({ id: profileMedia.id, purpose: profileMedia.purpose })
    .from(profileMedia)
    .where(and(eq(profileMedia.userId, user_id), inArray(profileMedia.id, ids)));
  const found = new Map(rows.map((row) => [row.id, row.purpose]));
  if (items.some((item) => found.get(item.id.toLowerCase()) !== item.purpose)) throw missing();
  return {};
}
export function photoReferences(db: Db): Pick<FileApi, "savePhoto" | "checkPhotos" | "readPhoto"> {
  return {
    async savePhoto({ user_id, material_id, purpose }) {
      // 再次选用同一张图也签一个新编号，避免旧链接在换图后恢复。
      const [row] = await db
        .insert(profileMedia)
        .values({
          userId: user_id,
          materialId: material_id,
          purpose,
        })
        .returning({ id: profileMedia.id });
      if (!row) throw new AppError("unavailable", "暂时无法保存照片，请稍后重试");
      return row;
    },
    checkPhotos: (input) => checkPhotos(db, input),
    async readPhoto({ user_id, id, purpose }) {
      const [row] = await db
        .select({ material_id: profileMedia.materialId })
        .from(profileMedia)
        .where(
          and(
            eq(profileMedia.id, id),
            eq(profileMedia.userId, user_id),
            eq(profileMedia.purpose, purpose),
          ),
        );
      if (!row) throw missing();
      return row;
    },
  };
}
