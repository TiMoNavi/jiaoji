import type { Db } from "@jiaoji/db";
import { Handle, Uuid } from "@jiaoji/schema";
import { jsonBody, type httpGuards } from "@jiaoji/server";
import type { Context, Hono } from "hono";
import type { Authenticate, ProfileRoutesOptions, ProfileService } from "../index";
import { profileRuntime } from "../service/runtime";
import { requestedEvent } from "../event-query";
import { selectRuntime } from "../service/lens";
import { publishedView } from "../service/visibility";
import { detach } from "./edit";
import { choose, readBytes, type Access } from "./files";
import { missing, selection, visiblePurpose } from "./selection";

type Guards = ReturnType<typeof httpGuards>;
type Routes = {
  service: ProfileService;
  options: ProfileRoutesOptions;
  authenticate: Authenticate;
  guards: Guards;
};

function uuid(value: string | undefined) {
  const id = Uuid.safeParse(value);
  if (!id.success) throw missing();
  return id.data.toLowerCase();
}

async function publicAccess(c: Context, { service, options, authenticate }: Routes, id: string) {
  const handle = Handle.safeParse(c.req.param("handle"));
  if (!handle.success) throw missing();
  const event = c.req.query("event_id");
  const eventId = event === undefined ? undefined : uuid(event);
  const owner = await options.identity.byHandle(handle.data);
  if (owner?.status !== "active") throw missing();
  const viewer = await authenticate(c.req.raw);
  const page = await publishedView(service, options, viewer, owner.id, eventId);
  if (!page) throw missing();
  return { user: owner.id, purpose: visiblePurpose(page.profile, id) };
}

async function privateAccess(c: Context, { service, guards, options }: Routes, id: string) {
  const user = await guards.signedIn(c);
  const owner = await options.identity.card(user);
  if (owner?.status !== "active") throw missing();
  const { profile } = await service.view(user);
  return { user, purpose: visiblePurpose(profile, id) };
}

type Permission = (c: Context, routes: Routes, id: string) => Promise<Access>;
function reader(routes: Routes, access: Permission) {
  return async (c: Context) => {
    c.header("Cache-Control", "private, no-store");
    c.header("Vary", "Cookie, Authorization");
    const id = uuid(c.req.param("mediaId"));
    const bytes = await readBytes(routes.options, id, () => access(c, routes, id));
    return c.body(bytes, 200, {
      "Content-Type": "image/webp",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
    });
  };
}

export function registerPhotos(
  api: Hono,
  db: Db,
  service: ProfileService,
  options: ProfileRoutesOptions,
  authenticate: Authenticate,
  guards: Guards,
) {
  const runtime = profileRuntime(db, options);
  const routes = { service, options, authenticate, guards };
  api.get("/profiles/:handle/media/:mediaId", reader(routes, publicAccess));
  api.get("/me/profile/media/:mediaId", reader(routes, privateAccess));
  api.post("/me/profile/photos", async (c) => {
    const user = await guards.writer(c);
    const selected = await selectRuntime(runtime, user, requestedEvent(c));
    return c.json(await choose(selected, user, await jsonBody(c, selection)));
  });
  api.delete("/me/profile/photos/:mediaId", async (c) => {
    const user = await guards.writer(c);
    const selected = await selectRuntime(runtime, user, requestedEvent(c));
    await detach(selected, user, uuid(c.req.param("mediaId")));
    return c.body(null, 204);
  });
}
