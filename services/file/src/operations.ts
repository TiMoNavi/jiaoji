import type { Db } from "@jiaoji/db";
import type { FILE_INTERNAL, InternalApi } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { log } from "@jiaoji/service-kit";
import { and, eq, sql, type SQL } from "drizzle-orm";
import { files } from "./db";
import type { Scanner } from "./scan";
import type { FileStorage } from "./storage";

export type Row = typeof files.$inferSelect;
export type FileApi = InternalApi<typeof FILE_INTERNAL>;
export type Upload = Parameters<FileApi["upload"]>[0];
export type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
export interface FileDeps {
  storage: FileStorage;
  scan: Scanner;
  clock?: () => Date;
}
export type UploadContext = Required<FileDeps> & { db: Db };

export const summary = (row: Row) => ({
  id: row.id,
  slot: row.slot,
  uploader_id: row.uploaderId,
  team_name: row.teamName,
  name: row.name,
  size: row.size,
  created_at: row.createdAt.toISOString(),
  superseded: row.supersededAt !== null,
});

export const expiredAfter = 30 * 60 * 1000;

export function checkDeadline(now: Date, deadline: Date | null) {
  if (deadline && !(now.getTime() < deadline.getTime()))
    throw new AppError("conflict", "上传已截止，请联系主办方");
}

export function checkPending(now: Date, row: Row) {
  if (row.status === "ready") return;
  if (now.getTime() - row.createdAt.getTime() > expiredAfter)
    throw new AppError("conflict", "上传已超时，请重新选择文件上传");
  checkDeadline(now, row.deadline);
}

export async function stored<T>(operation: () => Promise<T>) {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("unavailable", "暂时无法处理附件，请稍后重试");
  }
}

export async function discard(storage: FileStorage, key: string) {
  try {
    await storage.delete(key);
  } catch {
    log("warn", "附件对象未能清理，后续需核对存储");
  }
}

// 只清除实际删到的行，避免把检查中已换成新版本的对象一并删除。
export async function drop(db: Pick<Db, "delete">, storage: FileStorage, where: SQL) {
  const removed = await db.delete(files).where(where).returning({ storageKey: files.storageKey });
  for (const { storageKey } of removed) await discard(storage, storageKey);
  return removed.length;
}

export const missing = () => new AppError("not_found", "没有这个附件");

export async function find(db: Pick<Db, "select">, scope: string, id: string) {
  const [row] = await db
    .select()
    .from(files)
    .where(and(eq(files.id, id), eq(files.scope, scope)));
  if (!row) throw missing();
  return row;
}

export async function owned(context: UploadContext, request: Upload) {
  const row = await find(context.db, request.scope, request.id);
  if (row.uploaderId !== request.uploader_id.toLowerCase())
    throw new AppError("forbidden", "只能完成自己的上传");
  checkPending(context.clock(), row);
  return row;
}

export const lockSlot = (tx: Transaction, slot: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext(${slot.toLowerCase()}))`);
