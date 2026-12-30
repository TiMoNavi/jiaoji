import { eraseActivityData, removeEventActivities, expireFeedback } from "@jiaoji/activity/public";
import { createNotifyConsumer, notificationPoll } from "@jiaoji/notify/compose";
import { eraseRosterUser, removeEventRoster, revokeClearance } from "@jiaoji/roster/public";
import {
  createConsumer,
  runLoop,
  onShutdown,
  type EventTx,
  type ConsumerOptions,
} from "@jiaoji/service-kit";
import { Redis } from "ioredis";
import { startUpdateReader } from "../updates/reader";
import { eraseEventContent } from "../public";
import { advanceDuePhases } from "../phases/advance";
import { sendRetentionReminders } from "../retention";
import type { EventServiceOptions } from "./clients";
import type { Modules } from "./modules";

type Erase = (tx: EventTx, userId: string) => Promise<void>;
type Handlers = ConsumerOptions["handlers"];
const signupHandlers = (modules: Modules): Handlers => ({
  "event.duties.changed": ({ key, payload }, tx) =>
    modules.resumeWaitlist(tx, payload.event_id, key),
});

// 保持四个旧消费组的独立进度。升级时已读记录不回放，尚未确认的消息仍按原组处理。
function cleanup(options: EventServiceOptions, modules: Modules, redis: Redis) {
  const { db, objects } = options;
  const { identity } = modules.sources;
  const consumer = (name: string, erase: Erase, extra: Handlers = {}) =>
    createConsumer({
      db,
      redis,
      name,
      handlers: {
        ...extra,
        "account.deletion_requested": async ({ payload }, tx) => {
          const { deleting } = await identity.isDeleting({ user_id: payload.user_id });
          if (deleting) await erase(tx, payload.user_id);
        },
      },
    });
  return [
    consumer("event-erase", (tx, userId) => eraseEventContent(tx, objects ?? null, userId)),
    consumer("signup-erase", modules.eraseParticipant, signupHandlers(modules)),
    consumer(
      "activity-erase",
      async (tx, userId) => {
        await modules.eraseParticipant(tx, userId, true);
        await eraseActivityData(tx, userId);
      },
      {
        "event.deleted": ({ payload }, tx) => removeEventActivities(tx, payload.event_id),
      },
    ),
    consumer("roster-erase", eraseRosterUser, {
      "event.deleted": ({ payload }, tx) => removeEventRoster(tx, payload.event_id),
      "event.member.changed": async ({ payload }, tx) => {
        if (payload.state === "left" || payload.state === "removed")
          await revokeClearance(tx, payload.event_id, payload.user_id);
      },
    }),
  ];
}

export async function startJobs(options: EventServiceOptions, modules: Modules, redisUrl?: string) {
  const { db, clock = () => new Date() } = options;
  onShutdown(runLoop("生效已过撤销期的报名操作", modules.finishReviews, 500));
  onShutdown(runLoop("时段切换", () => advanceDuePhases(db), 5_000));
  onShutdown(runLoop("资料导出提醒", () => sendRetentionReminders(db), 60_000));
  onShutdown(
    runLoop(
      "清理过期活动评价",
      () => expireFeedback({ db, clock, events: modules.events }),
      3_600_000,
    ),
  );
  if (!redisUrl) return;
  onShutdown(startUpdateReader(modules.updates, redisUrl));
  const notify = createNotifyConsumer(db, new Redis(redisUrl), modules.sources);
  onShutdown(runLoop("接收通知", notificationPoll(notify), 2_000));
  onShutdown(runLoop("补发通知", modules.notifications.flush, 1_000));
  for (const consumer of cleanup(options, modules, new Redis(redisUrl))) {
    await consumer.ensureGroup();
    onShutdown(runLoop("活动数据清理", () => consumer.poll(), 2_000));
  }
}
