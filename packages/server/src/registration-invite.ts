import { AppError } from "@jiaoji/service-kit";
import { z } from "zod";
import type { ApiModule } from "./app";

// 只在账号注册响应和入口间传递。绝不从浏览器请求头推断账号。
export const registrationInviteHeader = "x-jiaoji-registration-invite";
const invitation = z.tuple([z.uuid(), z.string().regex(/^[A-Za-z0-9]{4,16}$/)]);
type Join = (userId: string, code: string) => Promise<{ state: string }>;

async function attemptJoin(join: Join, userId: string, code: string) {
  try {
    return await join(userId, code);
  } catch (error) {
    return {
      error:
        error instanceof AppError
          ? { code: error.code, message: error.message }
          : { code: "internal", message: "加入活动失败，请稍后在活动页重试" },
    };
  }
}

/** 仅对账号服务 POST /api/auth/register 的响应调用。报名失败不回滚账号。 */
export async function finishRegistration(response: Response, join: Join) {
  const value = response.headers.get(registrationInviteHeader);
  if (value === null) return response;
  const headers = new Headers(response.headers);
  headers.delete(registrationInviteHeader);
  const clean = () => new Response(response.body, { status: response.status, headers });
  const parsed = invitation.safeParse(value.split("."));
  if (!parsed.success || ![201, 303].includes(response.status)) return clean();
  const [userId, code] = parsed.data;
  if (response.status === 303) {
    await attemptJoin(join, userId, code);
    return clean();
  }
  const account = (await response.json()) as { id?: string };
  headers.delete("content-length");
  headers.delete("content-encoding");
  const invite = account.id === userId ? await attemptJoin(join, userId, code) : undefined;
  return Response.json({ ...account, invite }, { status: 201, headers });
}

/** 单机联调入口也采用生产入口的接续逻辑，保留所有会话 Cookie。 */
export function registrationInvites(join: Join): ApiModule {
  return (api) => {
    api.post("/auth/register", async (c, next) => {
      await next();
      const response = await finishRegistration(c.res, join);
      c.res.headers.delete(registrationInviteHeader);
      c.res = response;
    });
  };
}
