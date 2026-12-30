import { EVENT_STREAM, runLoop } from "@jiaoji/service-kit";
import { Redis } from "ioredis";
import type { UpdateFeed } from "./feed";

export function streamReader(feed: UpdateFeed, redis: Pick<Redis, "xrevrange" | "xread">) {
  let cursor: string | undefined;
  let generation = 0;
  const offline = () => {
    generation++;
    cursor = undefined;
    feed.close();
  };
  async function read() {
    const turn = generation;
    try {
      if (!cursor) {
        const [latest] = await redis.xrevrange(EVENT_STREAM, "+", "-", "COUNT", 1);
        if (turn !== generation) return 0;
        cursor = latest?.[0] ?? "0-0";
        feed.open();
      }
      const result = await redis.xread(
        "COUNT",
        128,
        "BLOCK",
        1000,
        "STREAMS",
        EVENT_STREAM,
        cursor,
      );
      for (const [id, fields] of result?.[0]?.[1] ?? []) {
        if (turn !== generation) break;
        cursor = id;
        feed.receive(fields);
      }
      return 0;
    } catch {
      offline();
      throw new Error("主办方更新通道断开，稍后重连");
    }
  }
  return { read, offline };
}

// 每个活动进程都必须收到同一次变更。只从当前游标向后读，重连时由页面补读最新数据。
export function startUpdateReader(feed: UpdateFeed, url: string) {
  const redis = new Redis(url, {
    commandTimeout: 5000,
    maxRetriesPerRequest: 1,
    connectTimeout: 5000,
  });
  const { offline, read } = streamReader(feed, redis);
  redis.on("close", offline);
  redis.on("error", offline);
  const stop = runLoop("主办方后台更新", read, 0);
  return async () => {
    offline();
    await stop();
    redis.disconnect();
  };
}
