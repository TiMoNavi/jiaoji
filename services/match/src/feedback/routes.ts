import { CompletedShareAction, MeetingFeedback, ShareIntention } from "@jiaoji/schema";
import { AppError, httpGuards, jsonBody, uuidParam, type ApiModule } from "@jiaoji/server";
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { FeedbackService } from "./service";

const base = "/match/events/:eventId/";
const meetings = base + "meetings/:grantId",
  sharing = base + "sharing",
  summary = base + "feedback/summary";
const event = (c: Context) => uuidParam(c, "eventId", "活动不存在");
const grant = (c: Context) => uuidParam(c, "grantId", "介绍不存在");
const limit = bodyLimit({
  maxSize: 2048,
  onError: () => {
    throw new AppError("payload_too_large", "只需提交所选反馈，请重试");
  },
});

export function createFeedbackModule(
  service: FeedbackService,
  authenticate: (request: Request) => Promise<string | null>,
  origin: string,
): ApiModule {
  const { signedIn, writer } = httpGuards(authenticate, origin, { sameHost: true });
  return (api) => {
    for (const path of [meetings, sharing + "/*", summary]) {
      api.use(path, limit, async (c, next) => {
        c.header("Cache-Control", "private, no-store");
        await next();
      });
    }
    api.get(meetings, async (c) =>
      c.json(await service.meeting(await signedIn(c), event(c), grant(c))),
    );
    api.put(meetings, async (c) => {
      const actor = await writer(c);
      return c.json(
        await service.answer(actor, event(c), grant(c), await jsonBody(c, MeetingFeedback)),
      );
    });
    api.get(sharing, async (c) => c.json(await service.sharing(await signedIn(c), event(c))));
    api.put(sharing, async (c) => {
      const actor = await writer(c);
      return c.json(await service.intention(actor, event(c), await jsonBody(c, ShareIntention)));
    });
    api.post(sharing + "/actions", async (c) => {
      const actor = await writer(c);
      return c.json(await service.share(actor, event(c), await jsonBody(c, CompletedShareAction)));
    });
    api.get(summary, async (c) => c.json(await service.summary(await signedIn(c), event(c))));
  };
}
