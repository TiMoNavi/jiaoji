/** 附件服务（file）的内部接口。谁能传、谁能下由调用方判断，这里只按 scope 隔开。 */
import { z } from "zod";
import { IsoDateTime, Uuid } from "../common";
import { UploadTicket } from "../files";
import { method, query } from "./common";

/** 文件挂在哪里：scope 是板块实例，slot 是里面的一项 */
const Scope = z.object({ scope: Uuid });
const One = Scope.extend({ id: Uuid });
const Upload = One.extend({ uploader_id: Uuid });
const Deadline = IsoDateTime.nullable().optional();

export const StoredFile = z.object({
  id: Uuid,
  slot: Uuid,
  uploader_id: Uuid,
  team_name: z.string().nullable(),
  name: z.string(),
  size: z.number().int(),
  created_at: z.string(),
  superseded: z.boolean(),
});
export type StoredFile = z.infer<typeof StoredFile>;

export const PhotoPurpose = z.enum(["avatar", "project", "experience", "gallery"]);
export type PhotoPurpose = z.infer<typeof PhotoPurpose>;
const Photo = z.strictObject({ id: Uuid, purpose: PhotoPurpose });
const Source = z.strictObject({ material_id: Uuid });

export const FILE_INTERNAL = {
  /** 映射只标明本人确认过的那次用途，不签发存储地址或复制原图。 */
  savePhoto: method(
    Source.extend({ user_id: Uuid, purpose: PhotoPurpose }),
    z.object({ id: Uuid }),
  ),
  checkPhotos: query(
    z.strictObject({ user_id: Uuid, items: z.array(Photo).max(200) }),
    z.object({}),
  ),
  readPhoto: query(Photo.extend({ user_id: Uuid }), Source),
  /** 占一个位置，返回直传凭据 */
  reserve: method(
    Scope.extend({
      slot: Uuid,
      event_id: Uuid,
      uploader_id: Uuid,
      admission_id: Uuid.nullable().optional(),
      deadline: Deadline,
      team_name: z.string().max(80).nullable(),
      name: z.string().max(120),
      size: z.number().int().positive(),
    }),
    UploadTicket,
  ),
  /** 仅调用方核验原始上传者及挂载项，不进入公开列表。 */
  upload: query(
    Upload,
    z.object({ file: StoredFile, admission_id: Uuid.nullable(), ready: z.boolean() }),
  ),
  /** 检查通过的字节先私存，等待调用方复核权限。 */
  inspect: method(Upload, z.object({}), 90_000),
  /** 新客户端复核后提交。旧调用方仍可一次完成检查与发布。 */
  complete: method(
    Upload.extend({ deadline: Deadline, inspected: z.literal(true).optional() }),
    StoredFile,
    90_000,
  ),
  /** 权限失效时只清理本次未发布的上传，不能撤掉已发布的版本。 */
  cancel: method(Upload.extend({ event_id: Uuid }), z.object({})),
  list: query(Scope, z.object({ files: z.array(StoredFile) })),
  /** 只给内部代理使用的短时签名地址，禁止直接返回给浏览器。 */
  link: query(One, z.object({ url: z.string() })),
  remove: method(One, z.object({})),
  removeScope: method(Scope, z.object({})),
};
