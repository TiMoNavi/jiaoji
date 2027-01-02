/** 人工发起的联系方式交换请求。AI 只起草来意，不具备发送请求的工具。 */
import type { ExchangeServices } from "./scope";
import { sendIntroduction, requestInput } from "./requests";
import { disconnect, updateInput, updateIntroduction } from "./mutations";
import { requestList } from "./pending";
import type { Db } from "@jiaoji/db";
import { z } from "zod";
import { AppError, httpGuards, uuidParam } from "@jiaoji/server";
import type { ApiModule } from "@jiaoji/server";
import { createSealer } from "./seal";
import { readInbox } from "./inbox";

type Writer = ReturnType<typeof httpGuards>["writer"];

function registerDecision(
  api: Parameters<ApiModule>[0],
  db: Db,
  writer: Writer,
  services: ExchangeServices,
) {
  api.delete("/contacts/friends/:id", async (c) => {
    c.header("Cache-Control", "private, no-store");
    await disconnect(db, services, await writer(c), uuidParam(c, "id", "没有这段好友关系"));
    return c.body(null, 204);
  });
  api.patch("/contacts/requests/:id", async (c) => {
    const userId = await writer(c);
    const id = z.string().uuid().safeParse(c.req.param("id"));
    if (!id.success) throw new AppError("not_found", "找不到这条请求");
    const input = updateInput.safeParse(await c.req.json().catch(() => null));
    if (!input.success)
      throw new AppError(
        "validation_failed",
        "请选择有效操作，补充留言需填写 1 至 500 字",
        input.error.issues,
      );
    c.header("Cache-Control", "private, no-store");
    return c.json(await updateIntroduction(db, services, userId, id.data, input.data));
  });
}

function registerRequest(
  api: Parameters<ApiModule>[0],
  db: Db,
  writer: Writer,
  services: ExchangeServices,
) {
  api.post("/contacts/requests", async (c) => {
    const requesterId = await writer(c);
    const input = requestInput.safeParse(await c.req.json().catch(() => null));
    if (!input.success)
      throw new AppError("validation_failed", "请检查介绍内容", input.error.issues);
    const result = await sendIntroduction(db, services, requesterId, input.data);
    c.header("Cache-Control", "no-store");
    return c.json(result, result.already_sent ? 200 : 201);
  });
}

/** 发送介绍请求。忽略请求也只能在收件箱里由收件人操作。 */
export function createContactModule(
  db: Db,
  authenticate: (request: Request) => Promise<string | null>,
  origin: string,
  contactKey: string,
  services: ExchangeServices,
): ApiModule {
  const sealer = createSealer(contactKey);
  const { signedIn, writer } = httpGuards(authenticate, origin);
  return (api) => {
    api.get("/contacts/inbox", async (c) => {
      c.header("Cache-Control", "private, no-store");
      const userId = await signedIn(c);
      const peer = z.string().uuid().optional().safeParse(c.req.query("peer_id"));
      if (!peer.success) throw new AppError("validation_failed", "请指定有效的联系人");
      return c.json(await readInbox(db, services, sealer, userId, peer.data));
    });
    api.get("/contacts/requests", async (c) => {
      c.header("Cache-Control", "private, no-store");
      const userId = await signedIn(c);
      const event = z.string().uuid().safeParse(c.req.query("event_id"));
      if (!event.success) throw new AppError("validation_failed", "请指定这场活动");
      return c.json(
        await requestList(
          db,
          services,
          userId.toLowerCase(),
          event.data.toLowerCase(),
          c.req.query("include_friends") === "1",
        ),
      );
    });
    registerDecision(api, db, writer, services);
    registerRequest(api, db, writer, services);
  };
}
