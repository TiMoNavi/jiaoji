import {
  CreateComment,
  CreateContentReport,
  CreatePost,
  ContentReportQuery,
  PostKind,
  PostPin,
  ResolveContentReport,
  UpdatePost,
} from "@jiaoji/schema";
import { AppError, type httpGuards, jsonBody, uuidParam } from "@jiaoji/server";
import type { Hono } from "hono";
import type { PlazaService } from "./create";

type PlazaRoutes = ReturnType<typeof httpGuards> & { plaza: PlazaService };

function registerPostQueries(api: Hono, { plaza, signedIn }: PlazaRoutes) {
  api.get("/events/:id/posts", async (c) => {
    const kind = PostKind.safeParse(c.req.query("kind"));
    const filter = {
      kind: kind.success ? kind.data : undefined,
      mine: c.req.query("mine") === "1",
    };
    return c.json(
      await plaza.posts(
        uuidParam(c, "id", "活动不存在"),
        await signedIn(c),
        c.req.query("cursor"),
        filter,
      ),
    );
  });
  api.get("/events/:id/posts/:postId", async (c) =>
    c.json(
      await plaza.getPost(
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
      await plaza.updatePost(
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
      await plaza.createPost(
        uuidParam(c, "id", "活动不存在"),
        userId,
        await jsonBody(c, CreatePost),
      ),
      201,
    );
  });
  api.delete("/events/:id/posts/:postId", async (c) => {
    await plaza.deletePost(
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
      await plaza.pin(uuidParam(c, "id", "活动不存在"), userId, uuidParam(c, "postId"), pinned),
    );
  });
  api.post("/events/:id/posts/:postId/like", async (c) =>
    c.json(
      await plaza.like(uuidParam(c, "id", "活动不存在"), await writer(c), uuidParam(c, "postId")),
    ),
  );
  api.get("/events/:id/posts/:postId/comments", async (c) =>
    c.json(
      await plaza.comments(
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
      await plaza.addComment(
        uuidParam(c, "id", "活动不存在"),
        userId,
        uuidParam(c, "postId"),
        input,
      ),
      201,
    );
  });
  api.delete("/events/:id/posts/:postId/comments/:commentId", async (c) => {
    await plaza.deleteComment(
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
      await plaza.uploadImage(uuidParam(c, "id", "活动不存在"), userId, bytes, size),
      201,
    );
  });
  api.get("/events/:id/images/:imageId", async (c) => {
    const image = await plaza.image(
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
    c.json(await plaza.photos(uuidParam(c, "id", "活动不存在"), await signedIn(c))),
  );
}

function registerReports(api: Hono, { plaza, signedIn, writer }: PlazaRoutes) {
  const base = "/events/:id/content-reports";
  api.post(base, async (c) => {
    const user = await writer(c);
    const input = await jsonBody(c, CreateContentReport);
    return c.json(await plaza.reportPost(uuidParam(c, "id"), user, input), 201);
  });
  api.get(base, async (c) => {
    const user = await signedIn(c);
    const query = ContentReportQuery.safeParse(c.req.query());
    if (!query.success) throw new AppError("validation_failed", "请检查举报范围和分页参数");
    return c.json(await plaza.reports(uuidParam(c, "id"), user, query.data));
  });
  api.get(base + "/:reportId", async (c) => {
    const user = await signedIn(c);
    return c.json(await plaza.report(uuidParam(c, "id"), user, uuidParam(c, "reportId")));
  });
  api.post(base + "/:reportId/decision", async (c) => {
    const user = await writer(c);
    const input = await jsonBody(c, ResolveContentReport);
    return c.json(
      await plaza.resolveReport(uuidParam(c, "id"), user, uuidParam(c, "reportId"), input),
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
