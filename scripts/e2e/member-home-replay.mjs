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

export async function replay(api, db, authenticate, origin, sources, relayOutbox) {
  const { createNotifyConsumer } = await import("../../services/notify/src/consume.ts");
  const { createNotifyModule } = await import("../../services/notify/src/index.ts");
  const redis = transport();
  const consumer = createNotifyConsumer(db, redis, sources);
  await consumer.ensureGroup();
  const { register, service } = createNotifyModule(db, authenticate, origin, sources);
  register(api);
  async function wait() {
    await relayOutbox({ db, redis, source: "offline" });
    await consumer.poll();
    for (let i = 0; i < 100; i++) {
      if (!(await service.flush())) return;
    }
    throw new Error("通知投递次数超过虚构场景上限");
  }
  const summary = ({ event_id, user_id }) => service.summary(user_id, event_id);
  return { notifications: { summary }, wait };
}
