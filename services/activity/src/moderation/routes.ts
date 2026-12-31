import { ContentReportQuery, CreateContentReport, ResolveContentReport } from "@jiaoji/schema";
import { AppError, type httpGuards, jsonBody, uuidParam } from "@jiaoji/server";
import type { Hono } from "hono";
import { decide } from "./decision";
import { authorize, confirmAccess, list, present, record, type Moderation } from "./records";
import { submit } from "./submit";

export function registerReports(
  api: Hono,
  guards: ReturnType<typeof httpGuards>,
  runtime: Moderation,
) {
  const root = "/events/:id/activities/content-reports";
  api.post(root, async (c) => {
    const access = await authorize(runtime, uuidParam(c, "id"), await guards.writer(c));
    return c.json(await submit(runtime, access, await jsonBody(c, CreateContentReport)), 201);
  });
  api.get(root, async (c) => {
    const access = await authorize(runtime, uuidParam(c, "id"), await guards.signedIn(c));
    const query = ContentReportQuery.safeParse(c.req.query());
    if (!query.success || Object.values(c.req.queries()).some((values) => values.length !== 1)) {
      throw new AppError("validation_failed", "请检查举报列表的筛选条件");
    }
    const page = await list(runtime.db, access, query.data);
    await confirmAccess(runtime, access);
    return c.json(page);
  });
  api.get(root + "/:reportId", async (c) => {
    const access = await authorize(runtime, uuidParam(c, "id"), await guards.signedIn(c));
    const item = await record(runtime.db, access, uuidParam(c, "reportId"));
    await confirmAccess(runtime, access);
    return c.json(present(item));
  });
  api.post(root + "/:reportId/decision", async (c) => {
    const access = await authorize(runtime, uuidParam(c, "id"), await guards.writer(c));
    return c.json(
      await decide(
        runtime,
        access,
        uuidParam(c, "reportId"),
        await jsonBody(c, ResolveContentReport),
      ),
    );
  });
}
