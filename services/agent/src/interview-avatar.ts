import { Uuid } from "@jiaoji/schema";
import { AppError, type AgentTool, type Conversations } from "@jiaoji/server";

type ReadPreview = (
  userId: string,
  id: string,
) => Promise<{
  filename?: string | null;
  description?: string | null;
  face_count: number;
}>;

const definition = {
  name: "material_request_avatar",
  description:
    "本人要求换头像时，传入已就绪的照片 ID 展示预览，请本人点击设为头像。无需图像说明。本工具不修改头像，显示后等待本人选择。",
  inputSchema: {
    type: "object" as const,
    properties: { id: { type: "string", format: "uuid", description: "本人照片的材料 ID" } },
    required: ["id"],
    additionalProperties: false,
  },
};

// 本轮只能请求本人核对。图片字节、审核结果和最终保存不交给模型或对话记录。
export function confirmAvatarTool(
  chats: Pick<Conversations, "find">,
  read: ReadPreview,
): AgentTool {
  return {
    namespace: "material",
    auditName: "material.request_avatar",
    definition,
    async run({ userId, conversationId }, raw, ctx) {
      if (!ctx) throw new Error("头像确认需要访谈界面");
      const id = Uuid.safeParse(raw && typeof raw === "object" && "id" in raw ? raw.id : null);
      if (!id.success || !Uuid.safeParse(conversationId).success)
        throw new AppError("validation_failed", "请选择访谈中的照片");
      if (!(await chats.find(userId, conversationId, "profile")))
        throw new AppError("forbidden", "只能在本人的画像访谈里确认头像");
      const image = await read(userId, id.data);
      const directive_id = await ctx.emitUi({
        tool: "ui.confirm_avatar",
        args: {
          conversation_id: conversationId,
          material_id: id.data,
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
