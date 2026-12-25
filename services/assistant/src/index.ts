/** 助手配置的接口：主办方看本场有哪些助手、能勾哪些能力，以及保存（17 第 5 节）。 */
import { AssistantPreset, SaveAssistant } from "@jiaoji/schema";
import { AppError, type ApiModule, httpGuards, jsonBody, uuidParam } from "@jiaoji/server";
import type { AssistantService } from "./service";

export * from "./presets";
export * from "./service";

export function createAssistantModule(
  service: AssistantService,
  authenticate: (request: Request) => Promise<string | null>,
  /** 写接口只接受来自本站页面的请求 */
  origin: string,
): ApiModule {
  const { signedIn, writer } = httpGuards(authenticate, origin);

  return (api) => {
    api.get("/assistants/events/:eventId", async (c) => {
      const userId = await signedIn(c);
      c.header("Cache-Control", "private, no-store");
      return c.json(await service.list(userId, uuidParam(c, "eventId", "活动不存在")));
    });

    api.put("/assistants/events/:eventId/:preset", async (c) => {
      const userId = await writer(c);
      const preset = AssistantPreset.safeParse(c.req.param("preset"));
      if (!preset.success) throw new AppError("not_found", "没有这个助手");
      const input = await jsonBody(c, SaveAssistant);
      return c.json(
        await service.save(userId, uuidParam(c, "eventId", "活动不存在"), preset.data, input),
      );
    });
  };
}
