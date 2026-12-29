import { test } from "node:test";
import assert from "node:assert/strict";
import { checkRedis } from "./redis.mjs";

test("合并专项在连接前拒绝外部、默认库、带参数或未指定端口的目标", async () => {
  for (const target of [
    "invalid",
    "redis://example.org:6379/9",
    "redis://localhost/9",
    "redis://127.0.0.1:6379/0",
    "redis://localhost:6379/9?db=0",
    "redis://[::1]:99999/9",
    "redis://localhost:6379/9#0",
  ]) {
    await assert.rejects(
      checkRedis(target, () => assert.fail("不应连接")),
      /明确端口/,
    );
  }
});

test("合并专项只接受空的独立 Redis 库，失败与成功都断开", async () => {
  let closed = 0;
  const probe = (size) =>
    checkRedis("redis://127.0.0.1:16432/9", () => ({
      on: () => {},
      connect: async () => {},
      dbsize: async () => {
        if (size === null) throw new Error("底层错误");
        return size;
      },
      disconnect: () => {
        closed++;
      },
    }));
  await probe(0);
  await assert.rejects(probe(1), /已有数据/);
  await assert.rejects(probe(null), /无法核对/);
  assert.equal(closed, 3);
});
