/** 分享的路由：邀请页、活动海报。 */
import { POST_IMAGE_BYTES } from "@jiaoji/schema";
import { AppError, httpGuards, imageType, uuidParam, type ApiModule } from "@jiaoji/server";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createShareService } from "./service";

export { createShareService } from "./service";

function limitPosterRequests(api: Hono) {
  const limit = bodyLimit({
    maxSize: POST_IMAGE_BYTES + 1024,
    onError: () => {
      throw new AppError("payload_too_large", "图片太大了，请换一张小一点的");
    },
  });
  for (const path of [
    "/invites/:code",
    "/invites/:code/poster/*",
    "/events/:id/poster",
    "/events/:id/poster/*",
  ]) {
    api.use(path, limit, async (c, next) => {
      c.header("Cache-Control", "no-store");
      await next();
    });
  }
}

async function readPoster(c: Context) {
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (bytes.length > POST_IMAGE_BYTES)
    throw new AppError("payload_too_large", "图片太大了，请换一张小一点的");
  const contentType = imageType(bytes);
  if (!contentType) throw new AppError("validation_failed", "请选择 JPEG、PNG 或 WebP 图片");
  return { bytes, contentType };
}

function previewSize(c: Context) {
  const values = c.req.queries("preview");
  if (!values) return;
  const [size] = values;
  if (values.length === 1 && (size === "card" || size === "screen")) return size;
  throw new AppError("validation_failed", "请使用列表或头图预览");
}

export function createShareModule(
  authenticate: (request: Request) => Promise<string | null>,
  /** 写接口只接受来自本站页面的请求 */
  origin: string,
  options: Parameters<typeof createShareService>[0],
) {
  const service = createShareService(options);
  // 邀请页可能经局域网地址或备用域名打开
  const { signedIn, writer } = httpGuards(authenticate, origin, { sameHost: true });
  const event = (c: Context) => uuidParam(c, "id", "活动不存在");

  async function poster(c: Context, source: Parameters<typeof service.poster>[1]) {
    const image = await service.poster(uuidParam(c, "posterId"), source, previewSize(c));
    return c.body(Buffer.from(image.bytes), 200, {
      "Content-Type": image.contentType,
      "X-Content-Type-Options": "nosniff",
    });
  }

  const register: ApiModule = (api: Hono) => {
    limitPosterRequests(api);
    api.post("/events/:id/poster", async (c) => {
      const userId = await writer(c);
      const image = await readPoster(c);
      return c.json(await service.replacePoster(userId, event(c), image));
    });
    api.delete("/events/:id/poster", async (c) =>
      c.json(await service.replacePoster(await writer(c), event(c))),
    );
    api.get("/invites/:code/poster/:posterId", (c) => poster(c, { code: c.req.param("code")! }));
    api.get("/events/:id/poster/:posterId", async (c) =>
      poster(c, { eventId: event(c), userId: await signedIn(c) }),
    );
    api.get("/invites/:code", async (c) =>
      c.json(await service.publicByCode(c.req.param("code"), await authenticate(c.req.raw))),
    );
  };

  return { register, service };
}
