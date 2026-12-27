import type { Db } from "@jiaoji/db";
import { deletionConsumer } from "./deleted";
import { sweep } from "./due";
import {
  bounded,
  protect,
  unavailable,
  type RetentionOptions,
  type RetentionSources,
} from "./types";

export type { RetentionOptions, RetentionSources } from "./types";

/** poll 消费注销及删场。sweep 从第一页检查所有到期活动，返回本次新完成的场次数。 */
export function createMatchRetention(
  db: Db,
  sources: RetentionSources,
  options: RetentionOptions,
  clock: () => Date = () => new Date(),
) {
  const context = { ...options, db, sources, clock };
  const consumer = deletionConsumer(context);
  let ready = false;
  async function ensureGroup() {
    await protect(() => bounded(consumer.ensureGroup()));
    ready = true;
  }
  async function poll() {
    if (!ready) await ensureGroup();
    try {
      return await consumer.poll();
    } catch {
      // Redis 重启丢组时，下轮从保留的第一条重新读取，数据库仍按事件编号去重。
      ready = false;
      throw unavailable();
    }
  }
  return {
    ensureGroup,
    poll,
    sweep: () => protect(() => sweep(context)),
  };
}
