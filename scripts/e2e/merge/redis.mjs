import { createRequire } from "node:module";

const Redis = createRequire(new URL("../../../packages/service-kit/package.json", import.meta.url))(
  "ioredis",
);

function target(address) {
  if (
    /^redis:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):[1-9]\d{0,4}\/[1-9]\d*$/u.test(address) &&
    URL.canParse(address)
  )
    return address;
  throw new Error("合并专项需要本机 Redis 的明确端口和独立的非零测试库");
}

function createClient(address) {
  return new Redis(address, {
    lazyConnect: true,
    retryStrategy: () => null,
    maxRetriesPerRequest: 0,
    connectTimeout: 3000,
    commandTimeout: 3000,
  });
}

/** 先确认会话、限流与事件队列共用的库是空的。检查只读，绝不清库。 */
export async function checkRedis(address, create = createClient) {
  const client = create(target(address));
  client.on("error", () => {}); // connect 和 dbsize 会抛错，底层连接信息不写入日志
  try {
    await client.connect();
    if ((await client.dbsize()) === 0) return;
  } catch {
    throw new Error("无法核对 Redis 测试库，请检查本机测试实例和端口");
  } finally {
    client.disconnect();
  }
  throw new Error("Redis 测试库已有数据，请指定新的空库");
}
