import type { MaterialRuntime } from "./runtime";
import type { MaterialOwner } from "./types";
import { randomUUID } from "node:crypto";
import { addMaterial } from "./records";
import { redactMaterial } from "../files";
import { summarize } from "./metadata";
import { rowFor } from "./account";
import { AppError } from "@jiaoji/server";

export async function createUpload(
  runtime: MaterialRuntime,
  owner: MaterialOwner,
  input: {
    kind: "photo" | "file";
    mime: string;
    size_bytes: number;
    title: string;
    sha256: string;
  },
) {
  const { storage } = runtime;

  const id = randomUUID();
  const key = `uploads/${owner.userId}/${id}/original`;
  const upload = await storage.signUpload(key, input.mime, input.size_bytes);
  const row = await addMaterial(runtime, owner, {
    id,
    storageKey: key,
    mime: input.mime,
    sizeBytes: input.size_bytes,
    kind: input.kind,
    status: "uploaded",
    title: redactMaterial(input.title),
    sha256: Buffer.from(input.sha256, "hex"),
  });
  return { material: summarize(row), upload };
}

export async function completeUpload(runtime: MaterialRuntime, owner: MaterialOwner, id: string) {
  const { storage, deps } = runtime;

  const row = await rowFor(runtime, owner, id);
  if (!row.storageKey) throw new AppError("bad_request", "该材料没有上传文件");
  if (row.status !== "uploaded" && row.status !== "failed") return summarize(row);
  const header = await storage.head(row.storageKey).catch(() => {
    throw new AppError("conflict", "尚未确认文件上传完成");
  });
  if (header.size !== row.sizeBytes || header.mime !== row.mime) {
    throw new AppError("validation_failed", "上传文件的类型或大小与声明不一致");
  }
  await deps.enqueue({ id });
  return summarize(row);
}
