import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { AppError } from "@jiaoji/server";
import { materialDescribePhoto } from "@jiaoji/schema";
import { z } from "zod";
import { materials, media } from "../db";
import { accountOf, predicate } from "./account";
import type { DescribePhoto } from "../parser";
import { reviewSample } from "./photo-image";
import type { MaterialRuntime } from "./runtime";
import type { MaterialOwner, Transaction } from "./types";

const verdict = materialDescribePhoto.output.shape.moderation;
type Verdict = z.infer<typeof verdict>;
const reservation = z.object({ id: z.string(), until: z.number() });
const info = z.record(z.string(), z.unknown());
type Reserved = {
  imageId: string;
  variants: z.infer<typeof info>;
  review: z.infer<typeof reservation>;
  send: DescribePhoto;
};
type Result = { moderation: Verdict };
const unavailable = () =>
  new AppError("unavailable", "照片仍待审核，审核服务暂时不可用，请稍后重试");

async function lockedPhoto(tx: Transaction, owner: MaterialOwner, id: string) {
  const [row] = await tx
    .select({ status: materials.status, kind: materials.kind })
    .from(materials)
    .where(predicate(id, owner.userId))
    .for("update");
  if (!row || row.kind !== "photo") throw new AppError("not_found", "未找到照片");
  if (row.status !== "ready") throw new AppError("conflict", "请在照片处理完成后再审核");
  const [image] = await tx
    .select({ id: media.id, moderation: media.moderation, variants: media.variants })
    .from(media)
    .where(eq(media.materialId, id))
    .for("update");
  if (!image) throw new AppError("conflict", "照片处理结果不完整，请重新上传");
  return image;
}

/** 审核在事务外调用。同一张处理图的短期占用随图保存，进程中断后也能重试。 */
async function reserve(
  runtime: MaterialRuntime,
  owner: MaterialOwner,
  id: string,
): Promise<Reserved | Result> {
  return runtime.db.transaction(async (tx) => {
    const image = await lockedPhoto(tx, owner, id);
    const moderation = verdict.safeParse(image.moderation);
    if (!moderation.success) throw unavailable();
    if (moderation.data !== "pending") return { moderation: moderation.data };
    if (!runtime.deps.reviewPhoto) throw unavailable();
    const parsed = info.safeParse(image.variants);
    if (!parsed.success) throw new AppError("conflict", "照片处理信息不完整，请重新上传");
    const variants = parsed.data;
    const current = reservation.safeParse(variants.review);
    if (current.success && current.data.until > Date.now()) {
      throw new AppError("conflict", "照片正在审核中，请稍后查看");
    }
    const review = { id: randomUUID(), until: Date.now() + 90_000 };
    await tx
      .update(media)
      .set({ variants: { ...variants, review } })
      .where(eq(media.id, image.id));
    return { imageId: image.id, variants, review, send: runtime.deps.reviewPhoto };
  });
}

async function stillPending(tx: Transaction, owner: MaterialOwner, id: string, held: Reserved) {
  const image = await lockedPhoto(tx, owner, id);
  const variants = info.parse(image.variants);
  const current = reservation.safeParse(variants.review);
  if (
    image.id !== held.imageId ||
    !current.success ||
    current.data.id !== held.review.id ||
    image.moderation !== "pending" ||
    JSON.stringify(variants.variants) !== JSON.stringify(held.variants.variants)
  ) {
    throw new AppError("conflict", "照片或审核已更新，请重新确认");
  }
  return variants;
}

async function finish(
  runtime: MaterialRuntime,
  owner: MaterialOwner,
  id: string,
  held: Reserved,
  answer: Verdict,
) {
  return runtime.db.transaction(async (tx) => {
    const variants = await stillPending(tx, owner, id, held);
    delete variants.review;
    const timely = held.review.until > Date.now();
    const moderation = timely ? answer : "pending";
    await tx.update(media).set({ variants, moderation }).where(eq(media.id, held.imageId));
    return timely;
  });
}

async function active(runtime: MaterialRuntime, owner: MaterialOwner) {
  const account = await accountOf(runtime, owner.userId);
  if (account?.id !== owner.userId || account.status !== "active")
    throw new AppError("not_found", "未找到照片");
}

export async function reviewPhoto(
  runtime: MaterialRuntime,
  owner: MaterialOwner,
  id: string,
): Promise<Result> {
  const held = await reserve(runtime, owner, id);
  if ("moderation" in held) return held;
  let decision: Verdict = "pending";
  let failure: AppError | undefined;
  try {
    const sample = await reviewSample(runtime.storage, id, held.variants);
    // 等待读图时可能已经撤回，提交前、收到审核结果后都要重新核对。
    await active(runtime, owner);
    await runtime.db.transaction((tx) => stillPending(tx, owner, id, held));
    if (held.review.until <= Date.now()) throw unavailable();
    const result = await held.send(sample);
    await active(runtime, owner);
    decision = verdict.parse(result.moderation);
  } catch (error) {
    failure = error instanceof AppError ? error : unavailable();
  }
  const timely = await finish(runtime, owner, id, held, decision);
  if (failure) throw failure;
  if (!timely) throw unavailable();
  return { moderation: decision };
}
