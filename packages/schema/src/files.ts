/** 附件（18 第 5 节）。项目看板和获授权的日程资料共用。 */
import { z } from "zod";
import { Uuid } from "./common";

export const FILE_MAX_BYTES = 50 * 1024 * 1024;
export const FILES_PER_SLOT = 5;
/** 能传的扩展名；内容还要和扩展名对得上 */
export const FILE_EXTENSIONS = [
  "pdf",
  "doc",
  "docx",
  "ppt",
  "pptx",
  "xls",
  "xlsx",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "txt",
  "md",
  "csv",
  "zip",
] as const;

export const StartFileUpload = z.object({
  name: z.string().trim().min(1).max(120),
  size: z.number().int().positive().max(FILE_MAX_BYTES),
});
export type StartFileUpload = z.infer<typeof StartFileUpload>;

export const UploadTicket = z.object({
  id: Uuid,
  /** 浏览器把这些字段和文件一起 POST 到这个地址 */
  url: z.string(),
  fields: z.record(z.string(), z.string()),
});
export type UploadTicket = z.infer<typeof UploadTicket>;

export const EntryFile = z.object({
  id: Uuid,
  /** 项目编号或日程环节本次授权的附件位置。 */
  entry_id: Uuid,
  name: z.string(),
  size: z.number().int(),
  /** 上传那一刻的上传者和队伍，之后不变 */
  uploader_name: z.string(),
  team_name: z.string().nullable(),
  created_at: z.string(),
  /** 同名文件后来又传过，这是旧版本 */
  superseded: z.boolean(),
  /** 能不能由当前访问者撤下 */
  removable: z.boolean(),
});
export type EntryFile = z.infer<typeof EntryFile>;
export const EntryFileList = z.object({ files: z.array(EntryFile) });
export type EntryFileList = z.infer<typeof EntryFileList>;
export const FileLink = z.object({ url: z.string() });
