/** 把 outbox 里的领域事件发到 Redis Streams，并定期清理过期记录（13 第 5.4 节） */
import { createDb } from "@jiaoji/db";
import { purgeEvents, relayOutbox, runLoop } from "@jiaoji/service-kit";
import { Redis } from "ioredis";
import { outboxSources } from "./outbox-sources";

const PURGE_EVERY_MS = 3_600_000;

export function startEventRelay() {
  const url = process.env.REDIS_URL;
  if (!url) throw new Error("缺少 REDIS_URL");
  const sources = outboxSources(process.env);
  const redis = new Redis(url);
  // 每个库一条循环：某个库连不上不耽误别的库的事件
  const relays = sources.map(({ source, url }) => {
    const { db, client } = createDb(url);
    let purgedAt = 0;
    const stop = runLoop(`事件投递（${source}）`, async () => {
      if (Date.now() - purgedAt > PURGE_EVERY_MS) {
        await purgeEvents(db);
        purgedAt = Date.now();
      }
      return relayOutbox({ db, redis, source });
    });
    return async () => {
      await stop();
      await client.end();
    };
  });
  console.info(`事件投递已启动：${sources.map((item) => item.source).join("、")}`);
  return async () => {
    await Promise.all(relays.map((close) => close()));
    redis.disconnect();
  };
}
