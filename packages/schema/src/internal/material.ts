/** 材料（material）的内部接口。改这里只影响它的提供方和调用方。 */
import { z } from "zod";
import { Uuid } from "../common";
import { PhotoPurpose } from "./file";
import { method, query } from "./common";

const MaterialDigest = z.object({
  id: Uuid,
  kind: z.string(),
  title: z.string().optional(),
  url: z.string().optional(),
  status: z.string(),
  chunks: z.number().int(),
  excerpt: z.string().optional(),
});

export const MaterialToolName = z.enum([
  "material.list",
  "material.read",
  "material.fetch_link",
  "material.describe_photo",
]);

export const MATERIAL_INTERNAL = {
  /** 本人已解析好的资料正文；核对引文用 */
  texts: query(
    z.object({ user_id: Uuid, ids: z.array(Uuid) }),
    z.object({ items: z.array(z.object({ id: Uuid, text: z.string() })) }),
  ),
  /** 本人交过的资料：状态和开头一段 */
  digest: query(z.object({ user_id: Uuid }), z.object({ items: z.array(MaterialDigest) })),
  /** AI 的 material.* 工具；参数和返回按工具契约在提供方校验 */
  tool: method(
    z.object({ user_id: Uuid, name: MaterialToolName, input: z.unknown() }),
    z.object({ output: z.unknown() }),
    90_000,
  ),
  /** 本人访谈可预览待审图。指定主页用途时只取审核通过的 WebP。 */
  avatarImage: query(
    z.strictObject({ user_id: Uuid, id: Uuid, purpose: PhotoPurpose.optional() }),
    z.object({
      /** 无此回执只允许本人核对，兼容尚未支持分用途审核的服务。 */
      approved_for: PhotoPurpose.optional(),
      base64: z.string(),
      content_type: z.literal("image/webp"),
      filename: z.string().optional(),
      description: z.string().optional(),
      face_count: z.number().int(),
    }),
    30_000,
  ),
};
