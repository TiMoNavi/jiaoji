/**
 * 任务进程骨架。BullMQ 和各队列由负责的任务添加（12 材料、21 画像、41 推荐……）。
 * 约定：队列名与领域事件 topic 对应，例如 material.parse、profile.compile_card。
 */
import { DOMAIN_EVENT_TOPICS } from "@jiaoji/schema";

console.info(`worker 骨架已启动；已知领域事件：${DOMAIN_EVENT_TOPICS.join("、")}`);
