/**
 * 找人的 REST 接口：用户在对话里点开一张简卡，前端直接取详情，不用再绕一圈模型。
 * 详情含按同场读者权限裁剪的发布页。提供给模型的事实还需 AI 引用授权。
 */
import { Uuid } from "@jiaoji/schema";
import type { ApiModule } from "@jiaoji/server";
import { AppError } from "@jiaoji/server";
import { MatchError } from "./service";
import type { MatchService } from "./service";

export function createMatchModule(
  service: MatchService,
  authenticate: (request: Request) => Promise<string | null>,
): ApiModule {
  return (api) => {
    api.get("/match/people/:id", async (c) => {
      const userId = await authenticate(c.req.raw);
      if (!userId) throw new AppError("unauthorized", "请先登录");
      const id = Uuid.safeParse(c.req.param("id"));
      if (!id.success) throw new AppError("bad_request", "无效的人物 ID");
      const conversation = Uuid.safeParse(c.req.query("conversation"));
      try {
        const detail = await service.getPerson(
          { userId, ...(conversation.success ? { conversationId: conversation.data } : {}) },
          id.data,
        );
        c.header("Cache-Control", "private, no-store");
        return c.json(detail);
      } catch (error) {
        if (error instanceof MatchError) throw new AppError("not_found", error.message);
        throw error;
      }
    });
  };
}
