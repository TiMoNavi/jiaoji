import type { InitialSetup, RosterEvent, RosterSettings } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { eq } from "drizzle-orm";
import { accessLog, rosters, registrationClearances } from "../db";
import { assertRetained, availableUntil } from "./retention";
import { lockedManager, manager, record, settings } from "./access";
import { recordRosterChange } from "./changes";
import { requireEmptyDraft } from "./registration-proof";
import { rosterTransaction } from "./locking";
import { enrollment } from "./readiness";
import type { RosterRuntime } from "./runtime";
import type { Transaction } from "./types";

export function checkPurpose(event: RosterEvent, admits: boolean) {
  if (event.join_policy === "roster" && !admits) {
    throw new AppError(
      "conflict",
      "“只限名单”必须允许核验后直接入场。请先修改“谁能来”，再选只填资料",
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
      "已发布的“只限名单”活动须保留有效名单和可用的核验方式，请先修改“谁能来”",
    );
}

type Change = { eventId: string; userId: string; action: string; initial?: InitialSetup };

export async function changeRoster<T>(
  runtime: RosterRuntime,
  change: Change,
  write: (tx: Transaction, receipt: string) => Promise<T>,
) {
  const { eventId, userId, action, initial } = change;
  return rosterTransaction(runtime, eventId, async (tx) => {
    const event = await lockedManager(runtime, tx, change);
    if (initial) await requireEmptyDraft(tx, event, "roster");
    const deadline = availableUntil(event);
    const [logged] = await record(tx, eventId, userId, action, runtime.clock()).returning({
      id: accessLog.id,
    });
    const result = await write(tx, logged!.id);
    await validateChange(tx, event, runtime.clock());
    assertRetained(deadline, runtime.clock());
    return result;
  });
}

export async function configure(
  runtime: RosterRuntime,
  userId: string,
  eventId: string,
  { admits }: RosterSettings,
) {
  await manager(runtime, userId, eventId);
  await changeRoster(runtime, { userId, eventId, action: "configure" }, async (tx) => {
    const previous = await settings(tx, eventId);
    if (previous?.admits === admits) return;
    const [saved] = await tx
      .update(rosters)
      .set({ admits, updatedAt: runtime.clock() })
      .where(eq(rosters.eventId, eventId))
      .returning({ id: rosters.eventId });
    if (!saved) throw new AppError("conflict", "请先导入名单，再修改名单用途");
    if (!admits)
      await tx.delete(registrationClearances).where(eq(registrationClearances.eventId, eventId));
    await recordRosterChange(tx, eventId);
  });
}
