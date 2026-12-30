import type { EventEdit } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { EventRow } from "./types";

const fields = new Set(["announcement", "announcement_public", "announcement_revision"]);

export function onlyAnnouncement(edit: EventEdit) {
  const keys = Object.keys(edit);
  return keys.length > 0 && keys.every((key) => fields.has(key));
}

export function checkChatAnnouncement(edit: EventEdit) {
  if (Object.keys(edit).some((key) => fields.has(key)))
    throw new AppError("forbidden", "请到管理首页核对公告和可见范围后亲自发送");
}

export function initialAnnouncement(input: EventEdit) {
  if (!input.announcement) return {};
  return { announcement_public: input.announcement_public === true };
}

export function announcementState(row: EventRow) {
  // 旧版已发布的公告一直在邀请页展示。空公告和后来改写的正文不继承这个选择。
  const visible = row.settings.announcement_public;
  return {
    announcement_public:
      !!row.announcement &&
      (visible === true || (visible === undefined && row.status === "published")),
    // 仅改可见范围不重新发站内通知，也不让原收件人的通知失效。
    announcement_revision: row.settings.announcement_edit_revision ?? row.announcementRevision,
  };
}

/** 调用方已锁定本场。丢失回执后重交同一版本，只有正文和范围都吻合才算成功。 */
export function changeAnnouncement(row: EventRow, edit: EventEdit) {
  const previous = announcementState(row);
  const text = edit.announcement ?? row.announcement;
  const changed = text !== row.announcement;
  const visible =
    !!text && (edit.announcement_public ?? (!changed && previous.announcement_public));
  const same = !changed && visible === previous.announcement_public;
  const version = edit.announcement_revision;
  if (version !== undefined && version !== previous.announcement_revision) {
    if (!same || edit.announcement === undefined || !onlyAnnouncement(edit))
      throw new AppError("conflict", "公告或可见范围已变，请重新核对再发送");
  }
  if (same) {
    if (row.status === "draft" && text && row.settings.announcement_public === undefined)
      return { announcement_public: false };
    return;
  }
  return {
    announcement_public: visible,
    announcement_edit_revision: previous.announcement_revision + 1,
  };
}
