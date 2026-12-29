import type { Db } from "@jiaoji/db";
import { IntroductionRequest, type RecommendationProof } from "@jiaoji/schema";
import { AppError, httpGuards, type ApiModule, type Authenticate } from "@jiaoji/server";
import { allowedCallers, permitted } from "@jiaoji/service-kit";
import { createContactModule, createContactSubmission } from "../../src";

type Check = (user: string, input: IntroductionRequest) => RecommendationProof | null;

export function contactCallers(method: string) {
  return allowedCallers("contact", "api").filter((name) => permitted("contact", name, method));
}

// 测试入口负责登录、旧请求体和推荐取证；真正的联系方式服务不再对浏览器提供 POST。
export function contactFixture(
  db: Db,
  auth: Authenticate,
  origin: string,
  key: string,
  services: Parameters<typeof createContactModule>[4],
  verify?: Check,
): ApiModule {
  const register = createContactModule(db, auth, origin, key, services);
  const { submitIntroduction } = createContactSubmission(db, services);
  const { writer } = httpGuards(auth, origin);
  return (api) => {
    register(api);
    api.post("/contacts/requests", async (c) => {
      const user_id = await writer(c);
      const body = IntroductionRequest.safeParse(await c.req.json().catch(() => null));
      if (!body.success)
        throw new AppError("validation_failed", "请检查介绍内容", body.error.issues);
      const input = body.data;
      const proof = verify?.(user_id, input) ?? null;
      const result = await submitIntroduction({ user_id, input, proof });
      c.header("Cache-Control", "no-store");
      return c.json(result, result.already_sent ? 200 : 201);
    });
  };
}
