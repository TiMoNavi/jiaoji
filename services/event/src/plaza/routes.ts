import {
  CreateComment,
  CreateContentReport,
  CreatePost,
  ContentReportQuery,
  PostKind,
  PostPin,
  ResolveContentReport,
  UpdatePost,
  Uuid,
} from "@jiaoji/schema";
import { AppError, type httpGuards, jsonBody, uuidParam } from "@jiaoji/server";
import type { Context, Hono } from "hono";
import type { PlazaService } from "./create";

type PlazaRoutes = ReturnType<typeof httpGuards> & { plaza: PlazaService };

function scoped(service: PlazaService, c: Context, allowAlbum = false) {
  const params = new URL(c.req.url).searchParams;
  const ids = params.getAll("instance_id");
  const album = params.getAll("via_album");
  if (
    ids.length > 1 ||
    (ids.length && !Uuid.safeParse(ids[0]).success) ||
    (album.length && (!allowAlbum || album.length !== 1 || album[0] !== "1"))
  )
    throw new AppError("bad_request", "请从本场活动重新打开入口");
  return service.forInstance(ids[0]?.toLowerCase(), album.length === 1);
}

function registerPostQueries(api: Hono, { plaza, signedIn }: PlazaRoutes) {
  api.get("/events/:id/posts", async (c) => {
    const kind = PostKind.safeParse(c.req.query("kind"));
    const filter = {
      kind: kind.success ? kind.data : undefined,
      mine: c.req.query("mine") === "1",
    };
    return c.json(
      await scoped(plaza, c).posts(
        uuidParam(c, "id", "活动不存在"),
        await signedIn(c),
        c.req.query("cursor"),
        filter,
      ),
    );
  });
  api.get("/events/:id/posts/:postId", async (c) =>
    c.json(
      await scoped(plaza, c, true).getPost(
        uuidParam(c, "id", "活动不存在"),
        await signedIn(c),
        uuidParam(c, "postId"),
      ),
    ),
  );
}

function registerPostChanges(api: Hono, { plaza, writer }: PlazaRoutes) {
  api.patch("/events/:id/posts/:postId", async (c) => {
    const userId = await writer(c);
    const input = await jsonBody(c, UpdatePost);
    return c.json(
      await scoped(plaza, c).updatePost(
        uuidParam(c, "id", "活动不存在"),
        userId,
        uuidParam(c, "postId"),
        input,
      ),
    );
  });
  api.post("/events/:id/posts", async (c) => {
    const userId = await writer(c);
    return c.json(
      await scoped(plaza, c).createPost(
        uuidParam(c, "id", "活动不存在"),
        userId,
        await jsonBody(c, CreatePost),
      ),
      201,
    );
  });
  api.delete("/events/:id/posts/:postId", async (c) => {
    await scoped(plaza, c).deletePost(
      uuidParam(c, "id", "活动不存在"),
      await writer(c),
      uuidParam(c, "postId"),
    );
    return c.body(null, 204);
  });
}

function registerReactions(api: Hono, { plaza, signedIn, writer }: PlazaRoutes) {
  api.put("/events/:id/posts/:postId/pin", async (c) => {
    const userId = await writer(c);
    const { pinned } = await jsonBody(c, PostPin);
    return c.json(
      await scoped(plaza, c).pin(
        uuidParam(c, "id", "活动不存在"),
        userId,
        uuidParam(c, "postId"),
        pinned,
      ),
    );
  });
  api.post("/events/:id/posts/:postId/like", async (c) =>
    c.json(
      await scoped(plaza, c, true).like(
        uuidParam(c, "id", "活动不存在"),
        await writer(c),
        uuidParam(c, "postId"),
      ),
    ),
  );
  api.get("/events/:id/posts/:postId/comments", async (c) =>
    c.json(
      await scoped(plaza, c).comments(
        uuidParam(c, "id", "活动不存在"),
        await signedIn(c),
        uuidParam(c, "postId"),
      ),
    ),
  );
}

function registerComments(api: Hono, { plaza, writer }: PlazaRoutes) {
  api.post("/events/:id/posts/:postId/comments", async (c) => {
    const userId = await writer(c);
    const input = await jsonBody(c, CreateComment);
    return c.json(
      await scoped(plaza, c).addComment(
        uuidParam(c, "id", "活动不存在"),
        userId,
        uuidParam(c, "postId"),
        input,
      ),
      201,
    );
  });
  api.delete("/events/:id/posts/:postId/comments/:commentId", async (c) => {
    await scoped(plaza, c).deleteComment(
      uuidParam(c, "id", "活动不存在"),
      await writer(c),
      uuidParam(c, "postId"),
      uuidParam(c, "commentId"),
    );
    return c.body(null, 204);
  });
}

function registerImages(api: Hono, { plaza, signedIn, writer }: PlazaRoutes) {
  api.post("/events/:id/images", async (c) => {
    const userId = await writer(c);
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    const size = { width: Number(c.req.query("w")), height: Number(c.req.query("h")) };
    return c.json(
      await scoped(plaza, c).uploadImage(uuidParam(c, "id", "活动不存在"), userId, bytes, size),
      201,
    );
  });
  api.get("/events/:id/images/:imageId", async (c) => {
    const image = await scoped(plaza, c, true).image(
      uuidParam(c, "id", "活动不存在"),
      await signedIn(c),
      uuidParam(c, "imageId"),
    );
    // 名单资格、广场开关和举报处置均可变化，旧链接每次都要核对。
    return c.body(Buffer.from(image.bytes), 200, {
      "Content-Type": image.contentType,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
  });
  api.get("/events/:id/photos", async (c) =>
    c.json(await scoped(plaza, c).photos(uuidParam(c, "id", "活动不存在"), await signedIn(c))),
  );
}

function registerReports(api: Hono, { plaza, signedIn, writer }: PlazaRoutes) {
  const base = "/events/:id/content-reports";
  api.post(base, async (c) => {
    const user = await writer(c);
    const input = await jsonBody(c, CreateContentReport);
    return c.json(await scoped(plaza, c).reportPost(uuidParam(c, "id"), user, input), 201);
  });
  api.get(base, async (c) => {
    const user = await signedIn(c);
    const params = { ...c.req.query() };
    delete params.instance_id;
    const query = ContentReportQuery.safeParse(params);
    if (!query.success) throw new AppError("validation_failed", "请检查举报范围和分页参数");
    return c.json(await scoped(plaza, c).reports(uuidParam(c, "id"), user, query.data));
  });
  api.get(base + "/:reportId", async (c) => {
    const user = await signedIn(c);
    return c.json(
      await scoped(plaza, c).report(uuidParam(c, "id"), user, uuidParam(c, "reportId")),
    );
  });
  api.post(base + "/:reportId/decision", async (c) => {
    const user = await writer(c);
    const input = await jsonBody(c, ResolveContentReport);
    return c.json(
      await scoped(plaza, c).resolveReport(
        uuidParam(c, "id"),
        user,
        uuidParam(c, "reportId"),
        input,
      ),
    );
  });
}

export function registerPlazaRoutes(api: Hono, routes: PlazaRoutes) {
  registerPostQueries(api, routes);
  registerPostChanges(api, routes);
  registerReactions(api, routes);
  registerComments(api, routes);
  registerImages(api, routes);
  registerReports(api, routes);
}
