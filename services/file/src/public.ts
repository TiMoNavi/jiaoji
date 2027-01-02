/** 附件的内部接口实现。发布与撤下归文件服务，实时访问资格由项目看板复核。 */
import type { Db } from "@jiaoji/db";
import { FILE_MAX_BYTES, FILES_PER_SLOT } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { and, asc, eq, gt, isNull, lt, lte, ne, or } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { photoReferences } from "./photos";
import { files, profileMedia } from "./db";
import { supported } from "./inspect";
import {
  checkDeadline,
  checkPending,
  drop,
  expiredAfter,
  find,
  lockSlot,
  missing,
  owned,
  stored,
  summary,
  type FileApi,
  type FileDeps,
  type Row,
  type Transaction,
  type UploadContext,
} from "./operations";
import type { FileStorage } from "./storage";
import { inspectUpload } from "./verification";

export type { FileDeps } from "./operations";
type Reservation = Parameters<FileApi["reserve"]>[0];
type Completion = Parameters<FileApi["complete"]>[0];

async function dropExpired({ db, storage, clock }: UploadContext, scope: string) {
  const now = clock();
  const expired = or(
    lt(files.createdAt, new Date(now.getTime() - expiredAfter)),
    lte(files.deadline, now),
  );
  await drop(db, storage, and(eq(files.scope, scope), ne(files.status, "ready"), expired)!);
}

async function nextRevision(tx: Transaction, input: Reservation) {
  const current = await tx
    .select({ name: files.name, revision: files.revision, supersededAt: files.supersededAt })
    .from(files)
    .where(and(eq(files.scope, input.scope), eq(files.slot, input.slot)));
  const otherNames = new Set(
    current
      .filter((row) => row.supersededAt === null && row.name !== input.name)
      .map((row) => row.name),
  );
  if (otherNames.size >= FILES_PER_SLOT)
    throw new AppError("conflict", `最多 ${FILES_PER_SLOT} 个附件，先撤下一个`);
  return current.reduce((latest, row) => Math.max(latest, row.revision), 0) + 1;
}

async function reserve(context: UploadContext, input: Reservation) {
  if (input.size > FILE_MAX_BYTES) throw new AppError("payload_too_large", "单个文件最多 50 MB");
  if (!supported(input.name)) throw new AppError("validation_failed", "不支持这种文件");
  const { clock, db, storage } = context;
  const deadline = input.deadline ? new Date(input.deadline) : null;
  checkDeadline(clock(), deadline);
  await dropExpired(context, input.scope);
  const id = randomUUID();
  const key = `attachments/${input.scope}/${id}`;
  // 签名不写对象。等签名成功再占位置，失败时不会挤掉其他附件。
  const ticket = await stored(() => storage.signUpload(key, input.size, deadline));
  await db.transaction(async (tx) => {
    await lockSlot(tx, input.slot);
    const revision = await nextRevision(tx, input);
    const createdAt = clock();
    checkDeadline(createdAt, deadline);
    await tx.insert(files).values({
      id,
      scope: input.scope,
      slot: input.slot,
      eventId: input.event_id,
      uploaderId: input.uploader_id,
      admissionId: input.admission_id ?? null,
      deadline,
      revision,
      teamName: input.team_name,
      name: input.name,
      size: input.size,
      storageKey: key,
      createdAt,
    });
  });
  return { id, ...ticket };
}

async function markVersion(tx: Transaction, row: Row, now: Date) {
  const versions = and(
    eq(files.scope, row.scope),
    eq(files.slot, row.slot),
    eq(files.name, row.name),
    eq(files.status, "ready"),
  );
  // 扫描晚回来的旧稿只保留为旧版本，不能把已经发布的新稿顶下去。
  const [later] = await tx
    .select({ id: files.id })
    .from(files)
    .where(and(versions, gt(files.revision, row.revision)))
    .limit(1);
  if (!later)
    await tx
      .update(files)
      .set({ supersededAt: now })
      .where(and(versions, isNull(files.supersededAt)));
  const [updated] = await tx
    .update(files)
    .set({ status: "ready", supersededAt: later ? now : null })
    .where(and(eq(files.id, row.id), eq(files.status, "checked")))
    .returning();
  if (!updated) throw missing();
  return summary(updated);
}

async function complete(context: UploadContext, request: Completion) {
  const row = request.inspected
    ? await owned(context, request)
    : await inspectUpload(context, request);
  if (row.status === "ready") return summary(row);
  if (row.status !== "checked") throw new AppError("conflict", "附件尚未完成检查，请稍后重试");
  return context.db.transaction(async (tx) => {
    await lockSlot(tx, row.slot);
    const current = await find(tx, row.scope, row.id);
    if (current.status === "ready") return summary(current);
    const now = context.clock();
    checkPending(now, current);
    checkDeadline(now, request.deadline ? new Date(request.deadline) : null);
    return markVersion(tx, current, now);
  });
}

function uploads(
  context: UploadContext,
): Pick<FileApi, "upload" | "inspect" | "complete" | "reserve" | "cancel"> {
  return {
    reserve: (input) => reserve(context, input),
    async upload(request) {
      const row = await owned(context, request);
      return { file: summary(row), admission_id: row.admissionId, ready: row.status === "ready" };
    },
    async inspect(request) {
      await inspectUpload(context, request);
      return {};
    },
    complete: (request) => complete(context, request),
    async cancel({ event_id, scope, id, uploader_id }) {
      const unposted = and(
        eq(files.id, id),
        eq(files.eventId, event_id),
        eq(files.scope, scope),
        eq(files.uploaderId, uploader_id),
        ne(files.status, "ready"),
      )!;
      await drop(context.db, context.storage, unposted);
      return {};
    },
  };
}

export function createFileApi(
  db: Db,
  { storage, scan, clock = () => new Date() }: FileDeps,
): FileApi {
  return {
    ...uploads({ db, storage, scan, clock }),
    ...photoReferences(db),
    async list({ scope }) {
      const rows = await db
        .select()
        .from(files)
        .where(and(eq(files.scope, scope), eq(files.status, "ready")))
        .orderBy(asc(files.createdAt), asc(files.revision), asc(files.id));
      return { files: rows.map(summary) };
    },
    async link({ scope, id }) {
      const row = await find(db, scope, id);
      if (row.status !== "ready") throw missing();
      return { url: await stored(() => storage.signDownload(row.storageKey, row.name)) };
    },
    async remove({ scope, id }) {
      const count = await drop(db, storage, and(eq(files.id, id), eq(files.scope, scope))!);
      if (!count) throw missing();
      return {};
    },
    async removeScope({ scope }) {
      await drop(db, storage, eq(files.scope, scope));
      return {};
    },
  };
}

/** 账号注销：清除本人的照片映射和附件 */
export async function eraseFiles(db: Pick<Db, "delete">, storage: FileStorage, userId: string) {
  await db.delete(profileMedia).where(eq(profileMedia.userId, userId));
  await drop(db, storage, eq(files.uploaderId, userId));
}
