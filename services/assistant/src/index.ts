/** 助手配置的接口：主办方看本场有哪些助手、能勾哪些能力，以及保存（17 第 5 节）。 */
import { AssistantPreset, SaveAssistant, Uuid } from "@jiaoji/schema";
import { AppError, type ApiModule } from "@jiaoji/server";
import type { Context } from "hono";
import type { AssistantService } from "./service";

export * from "./presets";
export * from "./service";

export function createAssistantModule(
  service: AssistantService,
  authenticate: (request: Request) => Promise<string | null>,
  /** 写接口只接受来自本站页面的请求 */
  origin: string,
): ApiModule {
  async function signedIn(c: Context) {
    const userId = await authenticate(c.req.raw);
    if (!userId) throw new AppError("unauthorized", "请先登录");
    return userId;
  }

  function eventId(c: Context) {
    const id = Uuid.safeParse(c.req.param("eventId"));
    if (!id.success) throw new AppError("not_found", "活动不存在");
    return id.data;
  }

  return (api) => {
    api.get("/assistants/events/:eventId", async (c) => {
      const userId = await signedIn(c);
      c.header("Cache-Control", "private, no-store");
      return c.json(await service.list(userId, eventId(c)));
    });

    api.put("/assistants/events/:eventId/:preset", async (c) => {
      if (c.req.header("Origin") !== origin) {
        throw new AppError("forbidden", "请从本站页面提交");
      }
      const userId = await signedIn(c);
      const preset = AssistantPreset.safeParse(c.req.param("preset"));
      if (!preset.success) throw new AppError("not_found", "没有这个助手");
      const input = SaveAssistant.safeParse(await c.req.json().catch(() => null));
      if (!input.success) {
        throw new AppError("validation_failed", "请检查填写的内容", input.error.issues);
      }
      return c.json(await service.save(userId, eventId(c), preset.data, input.data));
    });
  };
}
