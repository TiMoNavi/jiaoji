/** 把 outbox 里的领域事件发到 Redis Streams，并定期清理过期记录（13 第 5.4 节） */
import { createDb } from "@jiaoji/db";
import { purgeEvents, relayOutbox, runLoop } from "@jiaoji/service-kit";
import { Redis } from "ioredis";

const PURGE_EVERY_MS = 3_600_000;

export function startEventRelay() {
  const url = process.env.REDIS_URL;
  if (!url) throw new Error("缺少 REDIS_URL");
  const { db, client } = createDb();
  const redis = new Redis(url);
  let purgedAt = 0;
  const stop = runLoop("事件投递", async () => {
    if (Date.now() - purgedAt > PURGE_EVERY_MS) {
      await purgeEvents(db);
      purgedAt = Date.now();
    }
    return relayOutbox({ db, redis, source: "core" });
  });
  console.info("事件投递已启动");
  return async () => {
    await stop();
    redis.disconnect();
    await client.end();
  };
}
