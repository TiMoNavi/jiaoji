import type { ImageRef, LensConfig } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { toFact, type FactRow } from "../model";
import { ensureSession, loadDraft, save } from "../service/draft";
import { meta, rowFor, touch, validateItem } from "../service/facts";
import { place, seedLayout, unplace } from "../service/layout";
import { lensFor, prefetchLens } from "../service/lens";
import type { ProfileRuntime } from "../service/runtime";
import { OpError, type Draft, type DraftTransaction } from "../service/types";
import { checkSelection, selectedRow, type Selection } from "./selection";

type Revision = { user: string; draft: Draft; lens: LensConfig; now: Date };
type Edit<T> = (revision: Revision) => T;

async function edit<T>(runtime: ProfileRuntime, user: string, apply: Edit<T>) {
  const prefetched = await prefetchLens(runtime, user);
  if (prefetched.user?.status !== "active") throw new AppError("unauthorized", "请重新登录");
  return runtime.db.transaction(async (tx) => {
    const db = tx as unknown as DraftTransaction;
    const session = await ensureSession(db, user, true);
    if (session.eventId !== prefetched.sessionEventId)
      throw new AppError("conflict", "当前活动已变更，请刷新后重试");
    const { lens } = await lensFor(runtime, user, session, prefetched);
    const draft = await loadDraft(db, user);
    seedLayout(draft, lens);
    let result: T;
    try {
      result = apply({ draft, user, lens, now: runtime.clock() });
    } catch (error) {
      if (error instanceof OpError) throw new AppError("validation_failed", error.message);
      throw error;
    }
    await save(runtime, db, user, draft, session, lens, "user");
    return result;
  });
}

const labels = {
  avatar: "头像",
  project: "作品配图",
  experience: "经历配图",
  gallery: "照片墙图片",
};

function attachGallery(
  revision: Revision,
  row: FactRow | undefined,
  input: Selection,
  image: ImageRef,
) {
  const { draft, user, lens, now } = revision;
  const avatar = input.purpose === "avatar";
  const src = { kind: "photo" as const, materialId: input.material_id };
  const existing = row ? toFact(row).data : {};
  const caption = input.caption ?? existing.caption;
  const data = validateItem("gallery", { image, caption }).data;
  const text = typeof caption === "string" ? caption : image.alt;
  const item =
    row ??
    rowFor(user, "gallery", data, text, {
      audience: input.audience ?? "owner",
      eventId: null,
      origin: "user",
      src,
      by: "user",
      now,
    });
  item.data = data;
  item.text = text;
  item.aiUse = [];
  item.role = avatar ? "none" : "interest";
  item.sourceKind = "photo";
  item.status = "confirmed";
  if (input.audience) item.audience = input.audience;
  meta(item, { src, origin: "user", by: "user", confirmedAt: now.toISOString() });
  if (!avatar && !row) place(draft, lens, item);
  return item;
}

function updatePicture(row: FactRow, image?: ImageRef) {
  const next = { ...toFact(row).data };
  if (image) next.image = image;
  else delete next.image;
  // 配图操作不能顺带确认 AI 还在等待本人核对的文字。
  row.data = validateItem(row.blockType, next).data;
  meta(row, { by: "user" });
  return row;
}

export function attach(runtime: ProfileRuntime, user: string, input: Selection, id: string) {
  return edit(runtime, user, (revision) => {
    const row = checkSelection(revision.draft, input);
    const image: ImageRef = {
      mediaId: id,
      alt: input.alt || input.caption || labels[input.purpose],
      fit: input.purpose === "avatar" ? "cover" : "contain",
    };
    const changed =
      row && row.blockType !== "gallery"
        ? updatePicture(row, image)
        : attachGallery(revision, row, input, image);
    touch(revision.draft, changed, revision.now);
    return { fact_id: changed.id, media_id: id };
  });
}

export function detach(runtime: ProfileRuntime, user: string, id: string) {
  return edit(runtime, user, ({ draft, now }) => {
    const row = selectedRow(draft, id);
    if (row.blockType !== "gallery") {
      touch(draft, updatePicture(row), now);
      return;
    }
    row.status = "withdrawn";
    unplace(draft, row.id);
    touch(draft, row, now);
    draft.rows.delete(row.id);
  });
}
