/**
 * 任务进程骨架。BullMQ 和各队列由负责的任务添加（12 材料、21 画像、41 推荐……）。
 * 约定：队列名与领域事件 topic 对应，例如 material.parse、profile.compile_card。
 */
import { DOMAIN_EVENT_TOPICS } from "@jiaoji/schema";
import { startEventRelay } from "./events";
import { startMaterialWorker } from "./materials";

if (process.env.MATERIAL_WORKER_ENABLED === "1") {
  const close = startMaterialWorker();
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
      void close().catch(() => {
        process.exitCode = 1;
      });
    });
  }
}

if (process.env.EVENT_RELAY_ENABLED === "1") {
  const close = startEventRelay();
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
      void close().catch(() => {
        process.exitCode = 1;
      });
    });
  }
}

console.info(`worker 骨架已启动；已知领域事件：${DOMAIN_EVENT_TOPICS.join("、")}`);
