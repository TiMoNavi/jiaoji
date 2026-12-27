import type { RosterEvent, RosterSettings } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { eq } from "drizzle-orm";
import { accessLog, rosters, registrationClearances } from "../db";
import { assertRetained, availableUntil } from "./retention";
import { manager } from "./access";
import { rosterTransaction } from "./locking";
import { assertAvailable } from "./reservations";
import { enrollment } from "./readiness";
import type { RosterRuntime } from "./runtime";
import type { Transaction } from "./types";

const writeDeadlineMs = 30_000;

function checkDeadline(start: number) {
  if (performance.now() - start >= writeDeadlineMs) {
    throw new AppError("conflict", "名单更新超时，设置未保存，请刷新后再试");
  }
}

async function release(runtime: RosterRuntime, eventId: string, token: string) {
  const finish = () => runtime.events.finishRosterChange({ event_id: eventId, token });
  try {
    await finish();
  } catch {
    try {
      await finish();
    } catch {
      throw new AppError("unavailable", "暂时无法结束本次名单更新，请稍后刷新核对结果再试");
    }
  }
}

export function checkPurpose(event: RosterEvent, admits: boolean) {
  if (event.join_policy === "roster" && !admits) {
    throw new AppError(
      "conflict",
      "仅名单活动必须允许核验后直接入场。请先修改活动的入场方式，再选只填资料",
    );
  }
}

async function validateChange(tx: Transaction, event: RosterEvent, now: Date) {
  if (event.join_policy !== "roster") return;
  const state = await enrollment(tx, event.id);
  checkPurpose(event, state.admits);
  if (event.status !== "published" || (event.ends_at && Date.parse(event.ends_at) <= now.getTime()))
    return;
  if (!state.ready)
    throw new AppError(
      "conflict",
      "已发布的仅名单活动须保留有效名单和可用的核验方式，请先设置其他入场方式",
    );
}

type Change = { eventId: string; userId: string; action: string };

// 跨服务互斥有效期 60 秒。先取得活动快照，再开本地事务，提交前再次检查耗时。
export async function changeRoster<T>(
  runtime: RosterRuntime,
  { eventId, userId, action }: Change,
  write: (tx: Transaction) => Promise<T>,
) {
  const start = performance.now();
  const { token, event } = await runtime.events.beginRosterChange({ event_id: eventId });
  try {
    const deadline = availableUntil(event);
    return await rosterTransaction(runtime, eventId, async (tx) => {
      checkDeadline(start);
      assertRetained(deadline, runtime.clock());
      await assertAvailable(tx, eventId, runtime.clock());
      const result = await write(tx);
      await validateChange(tx, event, runtime.clock());
      await tx
        .insert(accessLog)
        .values({ eventId, actorId: userId, action, createdAt: runtime.clock() });
      checkDeadline(start);
      assertRetained(deadline, runtime.clock());
      return result;
    });
  } finally {
    await release(runtime, eventId, token);
  }
}

export async function configure(
  runtime: RosterRuntime,
  userId: string,
  eventId: string,
  { admits }: RosterSettings,
) {
  await manager(runtime, userId, eventId);
  await changeRoster(runtime, { userId, eventId, action: "configure" }, async (tx) => {
    const [saved] = await tx
      .update(rosters)
      .set({ admits, updatedAt: runtime.clock() })
      .where(eq(rosters.eventId, eventId))
      .returning({ id: rosters.eventId });
    if (!saved) throw new AppError("conflict", "请先导入名单，再修改名单用途");
    if (!admits)
      await tx.delete(registrationClearances).where(eq(registrationClearances.eventId, eventId));
  });
}
