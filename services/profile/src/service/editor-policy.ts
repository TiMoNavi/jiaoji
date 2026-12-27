import { containsContact } from "../model";
import { OpError } from "./types";

const imageFields = new Set(["src", "mediaId", "photo", "image", "avatar", "portrait", "preview"]);

export function touchesImage(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(([key, item]) => imageFields.has(key) || touchesImage(item));
}

/** 文字、卡片和 AI 提案都不能绕过本人选图时的归属与审核校验。 */
export function checkTextEdit(value: unknown, path?: string) {
  if (touchesImage(value) || path?.split("/").some((segment) => imageFields.has(segment))) {
    throw new OpError("validation_failed", "请在照片选择器里添加、更换或移除照片");
  }
}

export function checkBlockText(value: unknown) {
  checkTextEdit(value);
  if (containsContact(value)) throw new OpError("validation_failed", "联系方式请在联系面板中设置");
}

export function requireProfileBlock(block: string) {
  if (block === "seeking")
    throw new OpError("validation_failed", "本场需要请在活动里单独填写，不写入主页");
}
