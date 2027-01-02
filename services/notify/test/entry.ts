/** 模拟入口和联系服务两位调用者，验证通知原有行为。生产模块不持有联系服务客户端。 */
import type { Db } from "@jiaoji/db";
import {
  Uuid,
  type CONTACT_INTERNAL,
  type InternalApi,
  type IntroductionNotice,
} from "@jiaoji/schema";
import { AppError, httpGuards, uuidParam, type ApiModule, type Authenticate } from "@jiaoji/server";
import { z } from "zod";
import { unavailable } from "../src/access";
import { createNotifyService, type NotifySources } from "../src/service";

type Reviews = Partial<
  Pick<InternalApi<typeof CONTACT_INTERNAL>, "availableIntroductions" | "notificationTarget">
>;
export type FixtureSources = NotifySources & Reviews;
type Internal = ReturnType<typeof createNotifyService>["internal"];
type Recipient = Parameters<Internal["targets"]>[0];

async function checked(internal: Internal, reviews: Reviews, input: Recipient) {
  const { targets } = await internal.targets(input);
  const { user_id, event_id } = input;
  const confirmed: IntroductionNotice[] = [];
  try {
    if (reviews.availableIntroductions && (!input.id || targets.length > 1)) {
      for (let offset = 0; offset < targets.length; offset += 500) {
        const batch = targets.slice(offset, offset + 500);
        const result = await reviews.availableIntroductions({
          user_id,
          event_id,
          targets: batch.map(({ target_id, version }) => ({ target_id, version })),
        });
        confirmed.push(
          ...result.available.map((target) => ({ ...target, kind: "introduction" as const })),
        );
      }
    } else {
      for (const target of targets) {
        const verdict = await reviews.notificationTarget?.({ user_id, event_id, ...target });
        if (verdict?.available) confirmed.push(target);
      }
    }
  } catch {
    throw unavailable();
  }
  return confirmed;
}

const pagination = z.strictObject({
  limit: z.coerce.number().int().min(1).max(50).optional(),
  cursor: Uuid.optional(),
});

export function entryReads(internal: Internal, reviews: Reviews) {
  return {
    async page(user_id: string, event_id: string, options: z.infer<typeof pagination> = {}) {
      const confirmed = await checked(internal, reviews, { user_id, event_id });
      return internal.page({ user_id, event_id, ...options, confirmed });
    },
    async summary(user_id: string, event_id: string) {
      const confirmed = await checked(internal, reviews, { user_id, event_id });
      return internal.summary({ user_id, event_id, confirmed });
    },
    async open(user_id: string, event_id: string, id: string) {
      const confirmed = await checked(internal, reviews, { user_id, event_id, id });
      return internal.open({ user_id, event_id, id, confirmed });
    },
  };
}

export function readRoutes(
  auth: Authenticate,
  origin: string,
  service: ReturnType<typeof entryReads>,
): ApiModule {
  const { signedIn } = httpGuards(auth, origin, { sameHost: true });
  const root = "/events/:eventId/notifications";
  return (api) => {
    api.get(root, async (c) => {
      const user = await signedIn(c);
      const parsed = pagination.safeParse(c.req.query());
      if (!parsed.success) throw new AppError("bad_request", "请返回通知列表重新翻页。");
      return c.json(await service.page(user, uuidParam(c, "eventId", "活动不存在"), parsed.data));
    });
    api.get(root + "/:id/open", async (c) =>
      c.json(
        await service.open(
          await signedIn(c),
          uuidParam(c, "eventId", "活动不存在"),
          uuidParam(c, "id", "通知不存在"),
        ),
      ),
    );
  };
}

export function notificationFixture(db: Db, sources: FixtureSources) {
  const service = createNotifyService(db, sources);
  const { internal } = service;
  return {
    ...service,
    ...entryReads(internal, sources),
    async flush() {
      if (await service.flush()) return 1;
      const { job } = await internal.deliveryCandidate({});
      if (!job) return 0;
      const { kind, target_id, version, user_id, event_id } = job;
      let status: "available" | "expired" | "retry";
      try {
        const verdict = await sources.notificationTarget?.({
          kind,
          target_id,
          version,
          user_id,
          event_id,
        });
        status =
          verdict?.available === true
            ? "available"
            : verdict?.available === false
              ? "expired"
              : "retry";
      } catch {
        status = "retry";
      }
      await internal.settleDelivery({ ...job, status });
      return 1;
    },
  };
}
