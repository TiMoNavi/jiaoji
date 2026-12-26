import { Audience, FactId, ImageRef, PhotoPurpose, Uuid, type ProfileData } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { z } from "zod";
import { containsContact, toFact, type FactRow } from "../model";
import { purposeOf } from "../service/photo-approval";
import type { Draft } from "../service/types";

export const selection = z.strictObject({
  purpose: PhotoPurpose,
  material_id: Uuid,
  fact_id: FactId.optional(),
  replace_id: Uuid.optional(),
  audience: Audience.optional(),
  alt: z.string().trim().max(200).optional(),
  caption: z.string().trim().min(1).max(60).optional(),
  others_confirmed: z.boolean().optional(),
});

export type Selection = z.infer<typeof selection>;
export const missing = () => new AppError("not_found", "未找到这张照片");
const invalid = (message: string) => new AppError("validation_failed", message);

function mediaId(value: unknown) {
  const image = ImageRef.safeParse(value);
  return image.success ? image.data.mediaId : undefined;
}

export function visiblePurpose(profile: ProfileData, id: string): PhotoPurpose {
  if (profile.owner.avatar?.mediaId === id) return "avatar";
  const shown = new Set(
    profile.layout.blocks.filter((block) => !block.hidden).flatMap((block) => block.factIds),
  );
  for (const fact of profile.facts) {
    if (!shown.has(fact.id) || mediaId(fact.data.image) !== id) continue;
    const purpose = purposeOf({ blockType: fact.block, role: fact.role });
    if (purpose && purpose !== "avatar") return purpose;
  }
  throw missing();
}

function target(draft: Draft, input: Selection) {
  const { purpose, fact_id } = input;
  if (purpose === "avatar") {
    if (fact_id) throw invalid("请在头像入口直接选择照片");
    return [...draft.rows.values()].find((row) => purposeOf(row) === "avatar");
  }
  if (!fact_id) {
    if (purpose === "gallery") return undefined;
    throw invalid("请选择要添加图片的作品或经历");
  }
  const row = draft.rows.get(fact_id);
  if (!row) throw new AppError("not_found", "未找到这条内容，请刷新后重试");
  if (purposeOf(row) !== purpose) throw invalid("照片用途与所选内容不匹配");
  return row;
}

export function checkSelection(draft: Draft, input: Selection) {
  if (input.purpose !== "gallery" && input.caption) throw invalid("仅照片墙可以添加照片说明");
  if (containsContact([input.caption, input.alt])) throw invalid("请把联系方式放到联系方式面板");
  if (
    (input.purpose === "project" || input.purpose === "experience") &&
    input.audience !== undefined
  )
    throw invalid("配图与作品或经历共用可见范围，请在原条目中修改");
  const row = target(draft, input);
  const current = row ? mediaId(toFact(row).data.image) : undefined;
  if (current !== input.replace_id?.toLowerCase())
    throw new AppError("conflict", "照片已变更，请刷新后再替换");
  return row;
}

export function selectedRow(draft: Draft, id: string): FactRow {
  for (const row of draft.rows.values()) {
    if (purposeOf(row) && mediaId(toFact(row).data.image) === id) return row;
  }
  throw missing();
}
