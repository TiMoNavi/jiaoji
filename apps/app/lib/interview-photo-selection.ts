import type { PhotoTarget } from "@jiaoji/feature-profile/panel";

// 仅用户刚上传照片时才跟随本次上传结果。清空选择后不能回退到上一张素材。
export type PhotoMaterial = "upload" | { id: string } | undefined;

export function materialAfterRemoval(material: PhotoMaterial, removed: number, latest?: number) {
  return material === "upload" && removed === latest ? undefined : material;
}

export function photoSelection(slot: PhotoTarget, material?: PhotoMaterial) {
  return { key: slot.key, purpose: slot.purpose, mediaId: slot.image?.mediaId, material };
}

export function resolvePhotoSelection(
  slots: PhotoTarget[],
  selected: ReturnType<typeof photoSelection>,
) {
  const samePurpose = slots.filter((slot) => slot.purpose === selected.purpose);
  const match = samePurpose.find((slot) => slot.key === selected.key);
  if (match && match.image?.mediaId === selected.mediaId)
    return { slot: match, selection: selected };

  // 照片墙删除后回到「新增一张」，避免把原图填给头像，或自动覆盖墙上另一张图。
  const slot = match ?? samePurpose.find((row) => !row.image) ?? samePurpose[0] ?? slots[0]!;
  return { slot, selection: photoSelection(slot) };
}
