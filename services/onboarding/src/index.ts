/** 初步资料的页面接口：只读写本人的。没有 AI 工具。 */
import type { Db } from "@jiaoji/db";
import { type ApiModule, httpGuards, jsonBody } from "@jiaoji/server";
import type { Hono } from "hono";
import { z } from "zod";
import { createOnboarding } from "./public";

const onboardingInput = z.object({
  name: z.string().trim().min(1).max(40),
  role: z.string().trim().min(1).max(160),
  skills: z.array(z.string().trim().min(1).max(80)).max(8),
  interests: z.array(z.string().trim().min(1).max(80)).max(8),
  material: z.string().max(2000),
});

export function createOnboardingModule(
  db: Db,
  authenticate: (request: Request) => Promise<string | null>,
  origin: string,
  clock = () => new Date(),
) {
  const onboarding = createOnboarding(db);
  const { signedIn, writer } = httpGuards(authenticate, origin, { sameHost: true });
  const register: ApiModule = (api: Hono) => {
    api.use("/me/onboarding", async (c, next) => {
      c.header("Cache-Control", "no-store");
      await next();
    });
    // 由服务端持久化，切换登录域名或设备后仍能交给画像对话。
    api.get("/me/onboarding", async (c) => c.json(await onboarding.get(await signedIn(c))));
    api.put("/me/onboarding", async (c) => {
      const userId = await writer(c);
      const data = await jsonBody(c, onboardingInput);
      return c.json(await onboarding.save(userId, data, clock()));
    });
  };
  return { register };
}
