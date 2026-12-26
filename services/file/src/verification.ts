import { AppError } from "@jiaoji/server";
import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { files } from "./db";
import { inspect } from "./inspect";
import {
  checkPending,
  discard,
  drop,
  find,
  lockSlot,
  owned,
  stored,
  type Upload,
  type UploadContext,
  type Row,
} from "./operations";

async function validated(context: UploadContext, row: Row) {
  const { storage, scan } = context;
  const incomplete = () => new AppError("conflict", "文件还没有传完，请重试上传");
  if ((await stored(() => storage.size(row.storageKey))) !== row.size) throw incomplete();
  const bytes = await stored(() => storage.read(row.storageKey));
  if (!bytes || bytes.length !== row.size) throw incomplete();
  try {
    inspect(row.name, bytes);
    await stored(() => scan(bytes));
    return bytes;
  } catch (error) {
    if (error instanceof AppError && error.code === "validation_failed") {
      const pending = and(
        eq(files.id, row.id),
        eq(files.status, "pending"),
        eq(files.storageKey, row.storageKey),
      )!;
      await drop(context.db, storage, pending);
    }
    throw error;
  }
}

async function recordCheck({ db, clock }: UploadContext, input: Row, key: string) {
  return db.transaction(async (tx) => {
    await lockSlot(tx, input.slot);
    const row = await find(tx, input.scope, input.id);
    if (row.status !== "pending") return row;
    checkPending(clock(), row);
    const [saved] = await tx
      .update(files)
      .set({ status: "checked", storageKey: key })
      .where(and(eq(files.id, row.id), eq(files.status, "pending")))
      .returning();
    if (!saved) throw new AppError("conflict", "附件已经变化，请刷新后重试");
    return saved;
  });
}

// 上传地址在有效期内可再次写入。下载只指向服务端另存的、已经过检查的那份字节。
export async function inspectUpload(context: UploadContext, request: Upload) {
  const { storage, clock } = context;
  const row = await owned(context, request);
  if (row.status !== "pending") return row;
  const bytes = await validated(context, row);
  checkPending(clock(), row);
  const key = `verified/${row.scope}/${randomUUID()}`;
  try {
    await stored(() => storage.saveVerified(key, bytes));
    const checked = await recordCheck(context, row, key);
    if (checked.storageKey === key) await discard(storage, row.storageKey);
    else await discard(storage, key);
    return checked;
  } catch (error) {
    await discard(storage, key);
    throw error;
  }
}
