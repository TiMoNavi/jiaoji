import type { PhotoPurpose } from "@jiaoji/schema";
import { AppError, imageType } from "@jiaoji/server";
import type { ServiceOptions } from "../service";
import { loadDraft } from "../service/draft";
import type { ProfileRuntime } from "../service/runtime";
import { checkSelection, missing, type Selection } from "./selection";
import { attach } from "./edit";

export type Access = { user: string; purpose: PhotoPurpose };

function resources(options: ServiceOptions) {
  const files = options.files;
  const photo = options.materials.avatarImage;
  if (!files || !photo) throw new AppError("unavailable", "照片服务暂不可用，请稍后重试");
  return { files, photo };
}

async function approved(options: ServiceOptions, { user, purpose }: Access, materialId: string) {
  const { photo } = resources(options);
  const image = await photo({ user_id: user, id: materialId, purpose });
  if (image.approved_for !== purpose)
    throw new AppError("conflict", "照片尚未通过审核，请稍后重试");
  const maxSize = purpose === "avatar" ? 256 * 1024 : 1024 * 1024;
  if (image.base64.length > 4 * Math.ceil(maxSize / 3))
    throw new AppError("payload_too_large", "照片过大，请换一张照片");
  const bytes = Buffer.from(image.base64, "base64");
  if (
    bytes.length > maxSize ||
    image.content_type !== "image/webp" ||
    imageType(bytes) !== "image/webp"
  )
    throw new AppError("conflict", "照片处理结果无效，请换一张照片");
  return { bytes, faces: image.face_count };
}

export async function choose(runtime: ProfileRuntime, user: string, input: Selection) {
  const { files } = resources(runtime.options);
  // 在分配媒体编号前先检查目标，拿到草稿锁后再检查一次，避免过期页面覆盖新稿。
  checkSelection(await loadDraft(runtime.db, user, runtime.selection), input);
  const purpose = input.purpose;
  const { faces } = await approved(runtime.options, { user, purpose }, input.material_id);
  if (faces > 1 && !input.others_confirmed)
    throw new AppError("validation_failed", "照片中有其他人，请确认已获同意后再使用");
  const owner = await runtime.identity.card(user);
  if (owner?.status !== "active") throw new AppError("unauthorized", "请重新登录");
  const { id } = await files.savePhoto({ user_id: user, material_id: input.material_id, purpose });
  await files.checkPhotos({ user_id: user, items: [{ id, purpose }] });
  return attach(runtime, user, input, id);
}

export async function readBytes(
  options: ServiceOptions,
  id: string,
  access: () => Promise<Access>,
) {
  const first = await access();
  const { files } = resources(options);
  try {
    const { material_id } = await files.readPhoto({
      user_id: first.user,
      id,
      purpose: first.purpose,
    });
    const { bytes } = await approved(options, first, material_id);
    // 图片读取有网络等待。期间取消发布、撤回或改权限时，不把已拿到的字节交给访问者。
    const latest = await access();
    if (first.user !== latest.user || first.purpose !== latest.purpose) throw missing();
    return bytes;
  } catch (error) {
    if (error instanceof AppError && error.code === "unavailable") throw error;
    if (error instanceof AppError) throw missing();
    throw new AppError("unavailable", "暂时无法显示照片，请稍后重试");
  }
}
