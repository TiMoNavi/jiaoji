import type { Hono } from "hono";
import { Uuid } from "@jiaoji/schema";
import { AppError, requireOrigin } from "@jiaoji/server";
import { presentAccount } from "../account/service";
import { readInput, sessionCookie, type AuthRuntime } from "./runtime";

export function registerAccount(routes: Hono, auth: AuthRuntime) {
  const { accounts, origin, requireAccount } = auth;
  routes.get("/account/me", async (c) => c.json(presentAccount(await requireAccount(c))));
  routes.get("/account/consents", async (c) => {
    const user = await requireAccount(c);
    return c.json({
      owner_id: user.id,
      consents: await accounts.consents(user.id),
      policy_versions: accounts.versions,
    });
  });
  routes.patch("/account/consents/match", async (c) => {
    requireOrigin(c, origin);
    const user = await requireAccount(c);
    const { granted, policy_version: version, owner_id } = await readInput(c);
    const owner = Uuid.optional().safeParse(owner_id);
    if (!owner.success)
      throw new AppError("validation_failed", "无法核对账号，请重新打开页面再设置推荐。");
    if (owner.data !== undefined && owner.data.toLowerCase() !== user.id.toLowerCase())
      throw new AppError("conflict", "登录账号已变化，请重新打开页面再设置推荐。");
    if (typeof granted !== "boolean" || (granted && typeof version !== "string")) {
      throw new AppError("validation_failed", "请选择是否授权并确认当前政策版本");
    }
    await accounts.matchConsent(user.id, granted, granted ? (version as string) : "");
    return c.body(null, 204);
  });
  routes.patch("/account/handle", async (c) => {
    requireOrigin(c, origin);
    const user = await requireAccount(c);
    const { handle } = await readInput(c);
    if (typeof handle !== "string") throw new AppError("validation_failed", "请输入主页地址");
    return c.json(presentAccount(await accounts.rename(user.id, handle)));
  });
  registerAccountManagement(routes, auth);
}

function registerAccountManagement(routes: Hono, auth: AuthRuntime) {
  const { accounts, origin, clear, requireAccount } = auth;
  routes.get("/account/handles/:handle", async (c) => {
    const result = await accounts.lookupHandle(c.req.param("handle"));
    if (!result) throw new AppError("not_found", "主页地址不存在");
    return c.json(result);
  });
  routes.get("/account/export", async (c) => {
    const user = await requireAccount(c);
    c.header("Content-Disposition", 'attachment; filename="jiaoji-account.json"');
    return c.json(await accounts.exportAccount(user));
  });
  routes.delete("/account/me", async (c) => {
    requireOrigin(c, origin);
    const user = await requireAccount(c);
    await accounts.requestDeletion(user.id);
    clear(c, sessionCookie);
    return c.body(null, 202);
  });
}
