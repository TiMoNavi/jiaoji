import { FeedbackInput, Uuid } from "@jiaoji/schema";
import { AppError, type httpGuards, uuidParam } from "@jiaoji/server";
import type { Context, Hono } from "hono";
import type { FeedbackRuntime } from "./access";
import { readFeedback, saveFeedback } from "./service";

export type { FeedbackRuntime } from "./access";
export {
  eraseFeedback,
  expireFeedback,
  removeEventFeedback,
  removeInstanceFeedback,
} from "./retention";
export { feedbackSections } from "./totals";

async function input(c: Context) {
  const body = await c.req.json().catch(() => null);
  const parsed = FeedbackInput.safeParse(body);
  if (!parsed.success)
    throw new AppError("validation_failed", "请选择本场的评价选项和意见标签后重试");
  return parsed.data;
}

function instance(c: Context) {
  const params = new URL(c.req.url).searchParams;
  const values = params.getAll("instance_id");
  if (
    params.size !== values.length ||
    values.length > 1 ||
    (values.length && !Uuid.safeParse(values[0]).success)
  )
    throw new AppError("bad_request", "请从本场活动打开本人评价");
  return values[0]?.toLowerCase();
}

export function registerFeedback(
  api: Hono,
  guards: ReturnType<typeof httpGuards>,
  runtime: FeedbackRuntime,
) {
  const path = "/events/:id/activities/feedback";
  api.use(path, async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  api.get(path, async (c) => {
    const user = (await guards.signedIn(c)).toLowerCase();
    return c.json(await readFeedback(runtime, uuidParam(c, "id").toLowerCase(), user, instance(c)));
  });
  api.put(path, async (c) => {
    const user = (await guards.writer(c)).toLowerCase();
    return c.json(
      await saveFeedback(
        runtime,
        uuidParam(c, "id").toLowerCase(),
        user,
        await input(c),
        instance(c),
      ),
    );
  });
}
