import { ended, gate } from "./access";
import { fillWaitlist, waiting } from "./queue";
import { checkHost } from "./registration";
import type { SignupRuntime } from "./runtime";

// 兼容仍独立触发放行的调用。改设置的主路径直接在原事务中调用 fillWaitlist。
export async function admitPending(runtime: SignupRuntime, eventId: string) {
  const { clock, db } = runtime;
  const initial = await gate(runtime, eventId);
  if (
    initial?.status !== "published" ||
    initial.join_policy !== "open" ||
    initial.admissions_closed ||
    ended(initial, clock())
  )
    return;
  const before = await waiting(db, eventId, "pending");
  if (!before.length) return;
  const ids = new Set(before.map((row) => row.admissionId));
  const host = await checkHost(runtime, eventId);
  await db.transaction(async (tx) => {
    const event = await runtime.events.lockedGate(tx, eventId);
    if (
      event.status !== "published" ||
      event.join_policy !== "open" ||
      event.admissions_closed ||
      ended(event, clock())
    )
      return;
    await host(tx);
    await fillWaitlist(runtime, tx, event, ids);
  });
}
