import { api } from "@jiaoji/api-client";
import { draftPath } from "../draft-path";
import {
  ImageRef,
  Uuid,
  type Audience,
  type PhotoPurpose,
  type ProfileData,
  type ProfileFact,
} from "@jiaoji/schema";

export const audiences: Record<Audience, string> = {
  owner: "仅自己",
  connected: "已交换联系方式的人",
  event: "同场成员",
  members: "登录成员",
  public: "公开",
};
export type PhotoTarget = {
  key: string;
  purpose: PhotoPurpose;
  label: string;
  fact?: ProfileFact;
  image?: ImageRef;
};

function target(purpose: PhotoPurpose, label: string, fact?: ProfileFact): PhotoTarget {
  const image = ImageRef.safeParse(fact?.data.image).data;
  return { purpose, label, fact, image, key: fact?.id ?? purpose };
}

export function photoTargets(profile: ProfileData): PhotoTarget[] {
  const portrait = profile.facts.find((row) => row.block === "gallery" && row.role === "none");
  const rows = [target("avatar", "说明书头像", portrait)];
  for (const fact of profile.facts) {
    if (fact === portrait) continue;
    if (fact.block === "projects" || fact.block === "featured")
      rows.push(target("project", "作品 · " + fact.text, fact));
    if (fact.block === "experience") rows.push(target("experience", "经历 · " + fact.text, fact));
    if (fact.block === "gallery") rows.push(target("gallery", "照片墙 · " + fact.text, fact));
  }
  return [...rows, target("gallery", "照片墙 · 新增一张")];
}

type Choice = {
  materialId: string;
  audience: Audience;
  caption: string;
  others: boolean;
};

export function photoRequest({ purpose, fact, image }: PhotoTarget, choice: Choice) {
  if (!Uuid.safeParse(choice.materialId).success) throw new Error("请选择处理完成的照片。");
  if ((purpose === "experience" || purpose === "project") && !fact)
    throw new Error("请先选择作品或经历。");
  const caption = choice.caption.trim();
  return {
    purpose,
    material_id: choice.materialId,
    ...(purpose !== "avatar" && fact ? { fact_id: fact.id } : {}),
    ...(image?.mediaId ? { replace_id: image.mediaId } : {}),
    ...(purpose === "avatar" || purpose === "gallery" ? { audience: choice.audience } : {}),
    ...(purpose === "gallery" && caption ? { caption } : {}),
    ...(choice.others ? { others_confirmed: true } : {}),
  };
}

export async function selectPhoto(slot: PhotoTarget, choice: Choice, eventId?: string) {
  const response = await api<{ media_id: string; fact_id: string }>(
    draftPath("photos", eventId),
    "POST",
    photoRequest(slot, choice),
    AbortSignal.timeout(20000),
  );
  if (!Uuid.safeParse(response?.media_id).success || !response.fact_id)
    throw new Error("暂时无法核对照片，请重新读取草稿。");
}

export async function removePhoto(slot: PhotoTarget, eventId?: string) {
  const id = Uuid.safeParse(slot.image?.mediaId);
  if (!id.success) throw new Error("找不到这张照片，请重新读取草稿。");
  await api(
    draftPath("photos/" + id.data, eventId),
    "DELETE",
    undefined,
    AbortSignal.timeout(15000),
  );
}
