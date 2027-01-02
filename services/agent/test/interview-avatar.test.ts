import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { confirmAvatarTool } from "../src/public";

function fixture() {
  const userId = randomUUID(),
    conversationId = randomUUID(),
    id = randomUUID();
  const owner = { userId, conversationId, turn: 1 };
  const find = vi.fn(async (user: string, chat: string, module: string) =>
    user === userId && chat === conversationId && module === "profile"
      ? { id: chat, eventId: null }
      : null,
  );
  const preview = {
    filename: "照片.webp",
    description: "本人上传的虚构照片",
    face_count: 2,
    base64: "不交付照片内容",
  };
  const read = vi.fn(async () => preview);
  const emitUi = vi.fn(async () => randomUUID());
  const tool = confirmAvatarTool({ find }, read);
  return { tool, owner, id, find, read, emitUi, preview };
}

it("确认头像只从本人的画像对话拿预览，工具没有设置头像的接口", async () => {
  const { tool, owner, id, find, read, emitUi, preview } = fixture();
  const answer = await tool.run(owner, { id }, { emitUi });
  expect(find).toHaveBeenCalledWith(owner.userId, owner.conversationId, "profile");
  expect(read).toHaveBeenCalledWith(owner.userId, id);
  expect(emitUi).toHaveBeenCalledWith({
    tool: "ui.confirm_avatar",
    args: {
      conversation_id: owner.conversationId,
      material_id: id,
      filename: preview.filename,
      description: preview.description,
      face_count: 2,
    },
  });
  expect(answer).toMatchObject({ ok: true, message: expect.stringContaining("尚未更换") });
  expect(JSON.stringify(answer)).not.toContain(preview.description);
  expect(JSON.stringify(emitUi.mock.calls)).not.toContain(preview.base64);
});

it("会话不是本人的或编号不合法时，不读取照片也不下发卡片", async () => {
  const { tool, owner, id, read, emitUi } = fixture();
  for (const scope of [
    { ...owner, userId: randomUUID() },
    { ...owner, conversationId: randomUUID() },
  ])
    await expect(tool.run(scope, { id }, { emitUi })).rejects.toMatchObject({ code: "forbidden" });
  await expect(tool.run(owner, { id: "不是照片编号" }, { emitUi })).rejects.toMatchObject({
    code: "validation_failed",
  });
  expect(read).not.toHaveBeenCalled();
  expect(emitUi).not.toHaveBeenCalled();
});

it("个人照片被撤回，确认卡和模型都收不到内容", async () => {
  const { tool, owner, id, read, emitUi } = fixture();
  read.mockRejectedValueOnce(new Error("材料已撤回"));
  await expect(tool.run(owner, { id }, { emitUi })).rejects.toThrow("材料已撤回");
  expect(emitUi).not.toHaveBeenCalled();
});
