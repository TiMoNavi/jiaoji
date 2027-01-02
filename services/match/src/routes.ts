/**
 * 找人的 REST 接口：用户在对话里点开一张简卡，前端直接取详情，不用再绕一圈模型。
 * 详情含按同场读者权限裁剪的发布页。提供给模型的事实还需 AI 引用授权。
 */
import { z } from "zod";
import { Uuid } from "@jiaoji/schema";
import type { ApiModule } from "@jiaoji/server";
import { AppError } from "@jiaoji/server";
import { MatchError } from "./service";
import { detailSourceError } from "./service/results";
import type { MatchService } from "./service";

const detailRequest = z.strictObject({
  event_id: Uuid.optional(),
  conversation: Uuid.optional(),
  recommendation_id: Uuid.optional(),
  grant_id: Uuid.optional(),
});
function reader(request: Request, userId: string) {
  const input = new URL(request.url).searchParams;
  const parsed = detailRequest.safeParse(Object.fromEntries(input));
  if (!parsed.success || input.size !== Object.keys(parsed.data).length)
    throw new AppError("bad_request", "人物查看参数无效，请重新打开");
  const { event_id, conversation, recommendation_id, grant_id } = parsed.data;
  const viewer = {
    userId,
    eventId: event_id?.toLowerCase(),
    conversationId: conversation?.toLowerCase(),
    recommendationId: recommendation_id?.toLowerCase(),
    grantId: grant_id?.toLowerCase(),
  };
  const issue = detailSourceError(viewer);
  if (issue) throw new AppError("bad_request", issue);
  return viewer;
}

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
      const viewer = reader(c.req.raw, userId);
      try {
        const detail = await service.getPerson(viewer, id.data.toLowerCase());
        c.header("Cache-Control", "private, no-store");
        return c.json(detail);
      } catch (error) {
        if (error instanceof MatchError) throw new AppError("not_found", error.message);
        throw error;
      }
    });
  };
}
