import { Worker } from "bullmq";
import Redis from "ioredis";
import { createDb } from "@jiaoji/db";
import { createIdentityApi } from "@jiaoji/identity/account/public";
import { createMaterialRuntime, MATERIAL_QUEUE } from "@jiaoji/material";

export function startMaterialWorker(env: NodeJS.ProcessEnv = process.env) {
  const { db, client } = createDb(env.DATABASE_URL);
  const { service, queue, redis, connection } = createMaterialRuntime(
    db,
    env,
    undefined,
    createIdentityApi(db),
  );
  const workerRedis = new Redis({ ...connection, maxRetriesPerRequest: null });
  workerRedis.on("error", () => console.warn("材料任务 Redis 暂不可用"));
  const worker = new Worker<{ id: string }>(MATERIAL_QUEUE, (job) => service.process(job.data), {
    connection: workerRedis,
    concurrency: 2,
  });
  worker.on("error", () => console.warn("材料队列暂不可用"));
  worker.on("failed", (job) => console.warn(`材料任务失败：${job?.id ?? "未知"}`));
  return async () => {
    await worker.close();
    await queue.close();
    workerRedis.disconnect();
    redis.disconnect();
    await client.end();
  };
}
