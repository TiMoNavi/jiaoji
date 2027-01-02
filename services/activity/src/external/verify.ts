import { isDeepStrictEqual } from "node:util";
import type { ActivityRuntime } from "../service/runtime";
import type { Row, Snapshot, Viewer } from "../service/types";
import { viewer } from "../service/permissions";
import { find, withEventLock } from "../service/store";

/** 只在写入事务结束后使用。首页把管理者降为普通成员展示，复验仍用本人的真实职责。 */
export async function verifyInstance(
  runtime: ActivityRuntime,
  row: Row,
  snapshot: Snapshot,
  readerRole: Viewer["role"],
  liveClock = runtime.clock,
) {
  const { eventId, id, kind, kindVersion, version } = row;
  const { members, actor: reader } = snapshot;
  const actor = await viewer(runtime, eventId, reader.userId);
  if (readerRole !== actor.role || actor.participant !== reader.participant) return;
  return withEventLock(runtime, eventId, { actor, members }, async (tx, { event }) => {
    const latest = await find(tx, eventId, id);
    const now = liveClock();
    if (
      event?.status !== "published" ||
      event.id.toLowerCase() !== eventId.toLowerCase() ||
      (event.ends_at !== null && !(Date.parse(event.ends_at) > now.getTime())) ||
      !latest.open ||
      latest.version !== version ||
      latest.kind !== kind ||
      latest.kindVersion !== kindVersion ||
      !isDeepStrictEqual(latest.config, row.config)
    )
      return;
    // 成员撤回不改配置版本，必须投影锁内重读的状态。
    return { state: latest.state, now };
  });
}
