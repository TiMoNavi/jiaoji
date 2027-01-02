import { randomUUID } from "node:crypto";
import { lstat, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { notify } from "./alerts.mjs";
import { attempt, exclusive, readState, requireThat, writeNew, writeState } from "./local.mjs";
import { dumpMongo, prepareMongoRestore } from "./mongo.mjs";
import {
  assertEmptyBucket,
  hashFile,
  restoreObjects,
  saveObjects,
  verifyFiles,
  verifyObjects,
  withBucket,
} from "./objects.mjs";
import { dumpDatabase, restoreDatabase } from "./postgres.mjs";

const keys = (objects) => new Set(objects.map((item) => item.key));

function summary(command, { id, database, objects, mongo }) {
  const { results, references } = database.content;
  const tables = results.filter((entry) => entry.kind !== "S");
  return {
    command,
    id,
    tables: tables.length,
    rows: tables.reduce((count, table) => count + table.rows, 0),
    sequences: results.length - tables.length,
    files: objects.length,
    bytes: objects.reduce((count, item) => count + item.content.size, 0),
    references,
    ...(mongo && {
      mongoCollections: mongo.collections.length,
      mongoDocuments: mongo.collections.reduce((count, item) => count + item.documents, 0),
      mongoBytes: mongo.archive.size,
    }),
  };
}

async function archive(folder, id, store) {
  const dump = join(folder, "database.dump");
  const objects = await saveObjects(store, folder);
  const database = await dumpDatabase(dump, keys(objects));
  const mongo = await dumpMongo(folder);
  await verifyObjects(store, objects);
  await verifyFiles(folder, objects);
  const content = await hashFile(dump);
  requireThat(content.size > 0, "数据库导出为空，请检查导出工具。");
  // 旧工具不认识对话库，不能让它把部分恢复误报为全部完成。
  const manifest = {
    format: mongo ? 2 : 1,
    id,
    database,
    content,
    bucket: store.bucket,
    objects,
    mongo,
  };
  const path = join(folder, "manifest.json");
  await writeNew(path, JSON.stringify(manifest));
  await writeNew(join(folder, "complete.json"), JSON.stringify(await hashFile(path)));
  return summary("backup", manifest);
}

async function capture(home, id) {
  const folder = join(home, id);
  await mkdir(folder, { mode: 0o700 });
  await writeState(home, "backup.json", { state: "running", at: Date.now() });
  const result = await withBucket("S3_BUCKET", (store) => archive(folder, id, store));
  await writeState(home, "backup.json", { state: "ok", id, at: Date.now() });
  console.info(JSON.stringify(result));
}

export async function backup(home) {
  let acquired = false;
  try {
    await exclusive(home, "archive", async () => {
      acquired = true;
      await capture(home, randomUUID());
    });
  } catch (error) {
    console.error("本次备份未完成，保留上次完整备份。");
    const failure = { state: "failed", at: Date.now(), sent: false };
    // 未拿到锁的这次尝试不能覆盖正在运行的备份。
    const name = acquired ? "backup.json" : "backup-skipped.json";
    await writeState(home, name, failure);
    await notify(home, "backup");
    const current = await readState(home, name);
    if (current?.at === failure.at && current.state === "failed") {
      await writeState(home, name, { ...failure, sent: true });
    }
    throw error;
  }
}

async function checkArchive(folder, id) {
  requireThat((await lstat(folder)).isDirectory(), "备份目录不正确。");
  const complete = await readState(folder, "complete.json");
  const digest = await hashFile(join(folder, "manifest.json"));
  requireThat(isDeepStrictEqual(complete, digest), "备份未完成或清单损坏。");
  const manifest = await readState(folder, "manifest.json");
  const supported =
    (manifest?.format === 1 && manifest.mongo === undefined) ||
    (manifest?.format === 2 && manifest.mongo);
  requireThat(supported && manifest.id === id, "备份格式或编号不符。");
  const content = await hashFile(join(folder, "database.dump"));
  requireThat(isDeepStrictEqual(content, manifest.content), "数据库备份损坏，请改用其他完整备份。");
  await verifyFiles(folder, manifest.objects);
  return manifest;
}

export async function restore(home, id) {
  requireThat(/^[a-f0-9-]{36}$/.test(id), "请指定备份成功时输出的编号。");
  return exclusive(home, "archive", async () => {
    const folder = join(home, id);
    const manifest = await attempt("备份不完整，请改用完整备份。", () => checkArchive(folder, id));
    const restoreMongo = await prepareMongoRestore(folder, manifest.mongo);
    await withBucket("OPS_RESTORE_BUCKET", async (store) => {
      await assertEmptyBucket(store, manifest.bucket);
      await restoreDatabase(
        join(folder, "database.dump"),
        keys(manifest.objects),
        manifest.database,
      );
      await assertEmptyBucket(store, manifest.bucket);
      await restoreObjects(store, folder, manifest.objects);
      await restoreMongo?.();
    });
    console.info(JSON.stringify({ ...summary("restore", manifest), verified: true }));
  });
}
