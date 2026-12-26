import { type Conversations } from "@jiaoji/server";

import { Uuid, type InternalApi, type MATERIAL_INTERNAL } from "@jiaoji/schema";

import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { AppError } from "@jiaoji/server";
import type { ApiModule } from "@jiaoji/server";
import { type AgentTool } from "@jiaoji/server";
import type { createMeModule, MeAuthentication } from "./index";

type Image = Awaited<ReturnType<InternalApi<typeof MATERIAL_INTERNAL>["avatarImage"]>>;
type Photo = {
  bytes: Buffer<ArrayBuffer>;
  contentType: string;
  approved_for?: Image["approved_for"];
  filename: string | null;
  description: Image["description"];
  face_count: Image["face_count"];
};

const selection = z
  .object({ material_id: Uuid, conversation_id: Uuid, others_confirmed: z.boolean().optional() })
  .strict();

type ReadPhoto = (userId: string, id: string, purpose?: "avatar") => Promise<Photo>;
type CheckedPhoto = (
  userId: string | null,
  input: unknown,
  purpose?: "avatar",
) => Promise<{ userId: string; image: Photo; materialId: string }>;

function confirmAvatarTool(photo: CheckedPhoto): AgentTool {
  return {
    namespace: "material",
    auditName: "material.request_avatar",
    definition: {
      name: "material_request_avatar",
      description:
        "本人要求换头像时，传入已就绪的照片 ID 展示预览，请本人点击设为头像。无需图像说明。本工具不修改头像，显示后等待本人选择。",
      inputSchema: {
        type: "object",
        properties: { id: { type: "string", format: "uuid", description: "本人照片的材料 ID" } },
        required: ["id"],
        additionalProperties: false,
      },
    },
    async run({ userId, conversationId }, raw, ctx) {
      if (!ctx) throw new Error("头像确认需要访谈界面");
      const { id } = z.object({ id: Uuid }).parse(raw);
      const ids = { material_id: id, conversation_id: conversationId };
      const { image } = await photo(userId, ids);
      const directive_id = await ctx.emitUi({
        tool: "ui.confirm_avatar",
        args: {
          ...ids,
          filename: (image.filename || "已上传的照片").slice(0, 200),
          description:
            image.description === "用户上传的照片" ? undefined : image.description?.slice(0, 240),
          face_count: image.face_count,
        },
      });
      return { ok: true, directive_id, message: "已显示头像确认卡，等待本人点击，尚未更换" };
    },
  };
}

function avatarRoutes(
  authenticate: MeAuthentication,
  origin: string,
  photo: CheckedPhoto,
  save: ReturnType<typeof createMeModule>["setAvatar"],
): ApiModule {
  return (api) => {
    api.get("/me/avatar/material/:id", async (c) => {
      const { image } = await photo(await authenticate(c.req.raw), {
        material_id: c.req.param("id"),
        conversation_id: c.req.query("conversation_id"),
      });
      return c.body(image.bytes, 200, {
        "Content-Type": image.contentType,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      });
    });
    api.post("/me/avatar/material", bodyLimit({ maxSize: 1024 }), async (c) => {
      if (c.req.header("Origin") !== origin) throw new AppError("forbidden", "请从本站页面提交");
      const { userId, image, materialId } = await photo(
        await authenticate(c.req.raw),
        await c.req.json().catch(() => null),
        "avatar",
      );
      const home = await save(userId, image.bytes, image.contentType, materialId);
      return c.json({ avatar_version: home.avatar_version });
    });
  };
}

export function createInterviewAvatar(
  authenticate: MeAuthentication,
  origin: string,
  read: ReadPhoto,
  save: ReturnType<typeof createMeModule>["setAvatar"],
  chats: Conversations,
) {
  async function photo(userId: string | null, raw: unknown, purpose?: "avatar") {
    if (!userId) throw new AppError("unauthorized", "请先登录");
    const parsed = selection.safeParse(raw);
    if (!parsed.success) throw new AppError("validation_failed", "请选择访谈中的照片");
    const { conversation_id, material_id } = parsed.data;
    const conversation = await chats.find(userId, conversation_id, "profile");
    if (!conversation) throw new AppError("forbidden", "只能在本人的画像访谈里确认头像");
    const image = await read(userId, material_id, purpose);
    if (purpose && image.approved_for !== purpose)
      throw new AppError("conflict", "照片尚未通过审核，请稍后重试");
    if (purpose && image.face_count > 1 && !parsed.data.others_confirmed)
      throw new AppError("validation_failed", "照片中有其他人，请确认已获同意后再使用");
    return { userId, image, materialId: material_id };
  }
  return {
    tool: confirmAvatarTool(photo),
    register: avatarRoutes(authenticate, origin, photo, save),
  };
}
