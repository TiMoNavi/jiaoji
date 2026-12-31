import { randomUUID } from "node:crypto";

// 只替换 Redis 传输。消息内容来自业务提交的领域事件，收件人、跨场和已读仍由通知服务判断。
function transport() {
  const entries = [];
  return {
    async xadd(...fields) {
      entries.push([randomUUID(), fields.slice(fields.indexOf("*") + 1)]);
    },
    xgroup: async () => "OK",
    xautoclaim: async () => ["0-0", []],
    xreadgroup: async () => [["offline", entries.splice(0)]],
    xack: async () => 1,
    xpending: async () => {
      throw new Error("内存通知未能处理");
    },
  };
}

async function consume(db, redis, consumer, relayOutbox) {
  for (let batch = 0; batch < 100; batch++) {
    if (!(await relayOutbox({ db, redis, source: "offline" }))) return;
    await consumer.poll();
  }
  throw new Error("通知积压超过虚构场景上限");
}

export async function replay(api, db, authenticate, origin, sources, relayOutbox) {
  const { deliverIntroduction } = await import("../../services/contact/src/delivery.ts");
  const { createNotifyConsumer } = await import("../../services/notify/src/consume.ts");
  const { createNotifyModule } = await import("../../services/notify/src/index.ts");
  const { targetResolver } = await import("../../services/notify/src/targets.ts");
  const { createNotifications } = await import("../../apps/api/src/notifications.ts");
  const notificationTarget = targetResolver({
    event: sources.events.notificationTarget,
    activity: sources.activities.notificationTarget,
  });
  const providers = { ...sources, notificationTarget };
  const redis = transport();
  const consumer = createNotifyConsumer(db, redis, providers);
  await consumer.ensureGroup();
  const { register, service, internal } = createNotifyModule(db, authenticate, origin, providers);
  const notifications = createNotifications(authenticate, origin, {
    notifications: internal,
    contacts: sources.contacts,
  });
  notifications.register(api);
  register(api);
  async function wait() {
    await consume(db, redis, consumer, relayOutbox);
    for (let i = 0; i < 100; i++) {
      const ordinary = await service.flush();
      const introductions = await deliverIntroduction(
        internal,
        sources.contacts.notificationTarget,
      );
      if (!ordinary && !introductions) return;
    }
    throw new Error("通知投递次数超过虚构场景上限");
  }
  return { notifications, wait };
}
