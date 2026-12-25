/** 附件服务（file）的内部接口。谁能传、谁能下由调用方判断，这里只按 scope 隔开。 */
import { z } from "zod";
import { Uuid } from "../common";
import { UploadTicket } from "../files";
import { method, query } from "./common";

/** 文件挂在哪里：scope 是板块实例，slot 是里面的一项 */
const Scope = z.object({ scope: Uuid });
const One = Scope.extend({ id: Uuid });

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

export const FILE_INTERNAL = {
  /** 占一个位置，返回直传凭据 */
  reserve: method(
    Scope.extend({
      slot: Uuid,
      event_id: Uuid,
      uploader_id: Uuid,
      team_name: z.string().max(80).nullable(),
      name: z.string().max(120),
      size: z.number().int().positive(),
    }),
    UploadTicket,
  ),
  /** 传完了：识别类型、扫描，通过才算数。要读整个文件，时间给长一些 */
  complete: method(One.extend({ uploader_id: Uuid }), StoredFile, 90_000),
  list: query(Scope, z.object({ files: z.array(StoredFile) })),
  /** 几分钟后失效的下载地址 */
  link: query(One, z.object({ url: z.string() })),
  remove: method(One, z.object({})),
  removeScope: method(Scope, z.object({})),
};
