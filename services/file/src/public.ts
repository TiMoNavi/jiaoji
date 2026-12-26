/** 附件的内部接口实现，和账号注销时的清理。 */
import type { Db } from "@jiaoji/db";
import {
  FILE_MAX_BYTES,
  FILES_PER_SLOT,
  type FILE_INTERNAL,
  type InternalApi,
} from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { log } from "@jiaoji/service-kit";
import { and, asc, eq, isNull, lt, ne, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { files } from "./db";
import { inspect, supported } from "./inspect";
import type { Scanner } from "./scan";
import type { FileStorage } from "./storage";

type Row = typeof files.$inferSelect;
/** 占了位置一直没传完的，过这么久清掉 */
const PENDING_MS = 30 * 60 * 1000;

export interface FileDeps {
  storage: FileStorage;
  scan: Scanner;
  clock?: () => Date;
}

type FileApi = InternalApi<typeof FILE_INTERNAL>;
type Reservation = Parameters<FileApi["reserve"]>[0];
type UploadContext = Required<FileDeps> & { db: Db };

const summary = (row: Row) => ({
  id: row.id,
  slot: row.slot,
  uploader_id: row.uploaderId,
  team_name: row.teamName,
  name: row.name,
  size: row.size,
  created_at: row.createdAt.toISOString(),
  superseded: row.supersededAt !== null,
});

/** 删记录和对象。对象删不掉只记日志：记录没了就没有人能拿到下载地址 */
async function drop(db: Pick<Db, "delete">, storage: FileStorage, rows: Row[]) {
  for (const row of rows) {
    await db.delete(files).where(eq(files.id, row.id));
    await storage.delete(row.storageKey).catch((error: unknown) => {
      log("warn", "附件对象没有删掉", { key: row.storageKey, error });
    });
  }
}

async function find(db: Db, scope: string, id: string) {
  const [row] = await db
    .select()
    .from(files)
    .where(and(eq(files.id, id), eq(files.scope, scope)));
  if (!row) throw new AppError("not_found", "没有这个附件");
  return row;
}

async function dropExpired({ db, storage, clock }: UploadContext, scope: string) {
  await drop(
    db,
    storage,
    await db
      .select()
      .from(files)
      .where(
        and(
          eq(files.scope, scope),
          eq(files.status, "pending"),
          lt(files.createdAt, new Date(clock().getTime() - PENDING_MS)),
        ),
      ),
  );
}

async function reserveSlot(
  { db, clock }: UploadContext,
  input: Reservation,
  id: string,
  key: string,
) {
  await db.transaction(async (tx) => {
    // 同一项的上传排队，数量上限才作数
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.slot}))`);
    const current = await tx
      .select({ name: files.name })
      .from(files)
      .where(
        and(eq(files.scope, input.scope), eq(files.slot, input.slot), isNull(files.supersededAt)),
      );
    const others = current.filter((file) => file.name !== input.name);
    if (others.length >= FILES_PER_SLOT) {
      throw new AppError("conflict", `最多 ${FILES_PER_SLOT} 个附件，先撤下一个`);
    }
    await tx.insert(files).values({
      id,
      scope: input.scope,
      slot: input.slot,
      eventId: input.event_id,
      uploaderId: input.uploader_id,
      teamName: input.team_name,
      name: input.name,
      size: input.size,
      storageKey: key,
      createdAt: clock(),
    });
  });
}

async function inspectUpload({ db, storage, scan }: UploadContext, row: Row) {
  if ((await storage.size(row.storageKey)) !== row.size) {
    throw new AppError("conflict", "文件还没有传完");
  }
  const bytes = await storage.read(row.storageKey);
  try {
    inspect(row.name, bytes);
    await scan(bytes);
  } catch (error) {
    // 内容有问题的删掉；扫描服务连不上的留着，稍后可以再点完成
    if (error instanceof AppError && error.code === "validation_failed") {
      await drop(db, storage, [row]);
    }
    throw error;
  }
}

async function markReady({ db, clock }: UploadContext, row: Row, scope: string, id: string) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${row.slot}))`);
    await tx
      .update(files)
      .set({ supersededAt: clock() })
      .where(
        and(
          eq(files.scope, scope),
          eq(files.slot, row.slot),
          eq(files.name, row.name),
          eq(files.status, "ready"),
          ne(files.id, id),
          isNull(files.supersededAt),
        ),
      );
    const [updated] = await tx
      .update(files)
      .set({ status: "ready" })
      .where(eq(files.id, id))
      .returning();
    return updated!;
  });
}

function uploads(context: UploadContext): Pick<FileApi, "reserve" | "complete"> {
  const { db, storage } = context;
  return {
    async reserve(input) {
      if (input.size > FILE_MAX_BYTES)
        throw new AppError("payload_too_large", "单个文件最多 50 MB");
      if (!supported(input.name)) throw new AppError("validation_failed", "不支持这种文件");
      await dropExpired(context, input.scope);
      const id = randomUUID();
      const key = `attachments/${input.scope}/${id}`;
      await reserveSlot(context, input, id, key);
      return { id, ...(await storage.signUpload(key, input.size)) };
    },

    async complete({ scope, id, uploader_id }) {
      const row = await find(db, scope, id);
      if (row.uploaderId !== uploader_id) throw new AppError("forbidden", "只能完成自己的上传");
      if (row.status === "ready") return summary(row);
      await inspectUpload(context, row);
      const ready = await markReady(context, row, scope, id);
      return summary(ready);
    },
  };
}

export function createFileApi(
  db: Db,
  { storage, scan, clock = () => new Date() }: FileDeps,
): InternalApi<typeof FILE_INTERNAL> {
  return {
    ...uploads({ db, storage, scan, clock }),
    async list({ scope }) {
      const rows = await db
        .select()
        .from(files)
        .where(and(eq(files.scope, scope), eq(files.status, "ready")))
        .orderBy(asc(files.createdAt), asc(files.id));
      return { files: rows.map(summary) };
    },

    async link({ scope, id }) {
      const row = await find(db, scope, id);
      // 没扫过的不给下
      if (row.status !== "ready") throw new AppError("not_found", "没有这个附件");
      return { url: await storage.signDownload(row.storageKey, row.name) };
    },

    async remove({ scope, id }) {
      await drop(db, storage, [await find(db, scope, id)]);
      return {};
    },

    async removeScope({ scope }) {
      await drop(db, storage, await db.select().from(files).where(eq(files.scope, scope)));
      return {};
    },
  };
}

/** 账号注销：这个人传的附件全部删掉 */
export async function eraseFiles(
  db: Pick<Db, "select" | "delete">,
  storage: FileStorage,
  userId: string,
) {
  await drop(db, storage, await db.select().from(files).where(eq(files.uploaderId, userId)));
}
