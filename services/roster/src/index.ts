/** 名单的页面接口：主办方管理名单，参与者核验认领。没有 AI 工具。 */
import {
  RosterClaim,
  RosterCredentialKind,
  RosterImport,
  RosterPrefill,
  RosterSettings,
  RosterUpload,
} from "@jiaoji/schema";
import { AppError, type ApiModule, httpGuards, jsonBody, uuidParam } from "@jiaoji/server";
import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { RosterService } from "./service";

const BASE = "/events/:id/roster";

function protectRosterRoutes(api: Hono) {
  // 名单文件经 base64 放在请求体里
  const limit = bodyLimit({
    maxSize: 8 * 1024 * 1024,
    onError: () => {
      throw new AppError("payload_too_large", "文件最多 5 MB");
    },
  });
  for (const path of ["/events/:id/roster", "/events/:id/roster/*", "/roster/*"]) {
    api.use(path, limit);
    api.use(path, async (c, next) => {
      c.header("Cache-Control", "no-store");
      await next();
    });
  }
}
type RosterGuards = ReturnType<typeof httpGuards>;
function registerRosterManagement(
  api: Hono,
  service: RosterService,
  { signedIn, writer }: RosterGuards,
) {
  api.get(BASE, async (c) => c.json(await service.overview(await signedIn(c), uuidParam(c, "id"))));
  api.patch(BASE, async (c) => {
    const userId = await writer(c);
    await service.configure(userId, uuidParam(c, "id"), await jsonBody(c, RosterSettings));
    return c.body(null, 204);
  });
  api.delete(BASE, async (c) => {
    await service.destroy(await writer(c), uuidParam(c, "id"));
    return c.body(null, 204);
  });
  registerRosterOperations(api, service, writer);
}

function registerRosterOperations(
  api: Hono,
  service: RosterService,
  writer: RosterGuards["writer"],
) {
  api.post(`${BASE}/preview`, async (c) => {
    const userId = await writer(c);
    const { filename, content } = await jsonBody(c, RosterUpload);
    return c.json(await service.preview(userId, uuidParam(c, "id"), filename, content));
  });
  api.post(`${BASE}/import`, async (c) => {
    const userId = await writer(c);
    return c.json(
      await service.import(userId, uuidParam(c, "id"), await jsonBody(c, RosterImport.strict())),
    );
  });
  api.post(`${BASE}/credentials`, async (c) => {
    const userId = await writer(c);
    const { kind } = await jsonBody(c, z.object({ kind: RosterCredentialKind }));
    return c.json(await service.credentials(userId, uuidParam(c, "id"), kind));
  });
  api.post(`${BASE}/entries/:entryId/approve`, async (c) => {
    await service.approve(await writer(c), uuidParam(c, "id"), uuidParam(c, "entryId"));
    return c.body(null, 204);
  });
  api.post(`${BASE}/entries/:entryId/reject`, async (c) => {
    await service.reject(await writer(c), uuidParam(c, "id"), uuidParam(c, "entryId"));
    return c.body(null, 204);
  });
}
function registerClaimRoutes(
  api: Hono,
  service: RosterService,
  { signedIn, writer }: RosterGuards,
) {
  api.get(`${BASE}/mine`, async (c) =>
    c.json(await service.mine(await signedIn(c), uuidParam(c, "id"))),
  );
  api.put(`${BASE}/mine`, async (c) => {
    const userId = await writer(c);
    await service.confirm(userId, uuidParam(c, "id"), await jsonBody(c, RosterPrefill));
    return c.body(null, 204);
  });
  api.get("/roster/lookup", async (c) => {
    await signedIn(c);
    return c.json(await service.lookup(c.req.query("code") ?? ""));
  });
  api.post("/roster/claim", async (c) => {
    const userId = await writer(c);
    return c.json(await service.claim(userId, await jsonBody(c, RosterClaim)));
  });
}
export function createRosterModule(
  service: RosterService,
  authenticate: (request: Request) => Promise<string | null>,
  origin: string,
) {
  const guards = httpGuards(authenticate, origin, { sameHost: true });
  const register: ApiModule = (api: Hono) => {
    protectRosterRoutes(api);
    registerRosterManagement(api, service, guards);
    registerClaimRoutes(api, service, guards);
    service.registerForms(api, guards);
  };
  return { register };
}
