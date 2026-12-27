import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { AppError } from "@jiaoji/server";
import { afterAll, beforeAll, expect, it } from "vitest";
import { RosterOverview } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { entries } from "../src/db";
import { eraseRosterUser } from "../src/public";
import {
  claimEmail,
  claimStudent,
  enrollmentFixture,
  host,
  now,
  second,
  upload,
  visitor,
} from "./fixtures/enrollment";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

async function applications(admits = true) {
  const fixture = enrollmentFixture(db, "approval", {
    async cards({ ids }) {
      return {
        cards: ids.map((id) => ({
          id,
          displayName: "同名禾",
          status: "active",
          handle: null,
          avatarUpdatedAt: null,
        })),
      };
    },
  });
  const { service, peer, event, importRows, overview } = fixture;
  await importRows(upload(["student", "email"], admits));
  const submit = (user: string, student_id = "S001") =>
    service.claim(user, { ...claimStudent, student_id });
  const approve = (id: string) => service.approve(host, event.id, id);
  const reject = (id: string) => peer.reject(host, event.id, id);
  const mine = (user: string) => peer.mine(user, event.id);
  const row = async () => RosterOverview.parse(await overview()).entries[0]!;
  return { ...fixture, submit, approve, reject, mine, row };
}

it("S2 提交不占行。先到的冒领者和后到的同名本人各有独立申请，只有本人能最终认领", async () => {
  const { submit, approve, event, row, overview, mine, admit } = await applications();
  const first = await submit(visitor);
  const real = await submit(second);
  const stored = await db.select().from(entries).where(eq(entries.eventId, event.id));
  expect(stored[0]).toMatchObject({ status: "unclaimed", claimedBy: null, claimedAt: null });
  expect(first.reference).toMatch(/^[0-9A-F]{4}(-[0-9A-F]{4}){2}$/);
  expect(real.reference).not.toBe(first.reference);
  const entry = await row();
  expect(entry.applications).toHaveLength(2);
  const chosen = entry.applications.find((item) => item.reference === real.reference)!;
  expect(chosen).toMatchObject({ claimant: "同名禾", submitted_at: now });
  expect((await overview()).awaiting).toBe(2);
  await expect(approve(entry.id)).rejects.toMatchObject({ code: "conflict" });
  await approve(chosen.id);
  expect(await mine(second)).toMatchObject({ state: "claimed", prefill: { name: "虚构林" } });
  expect((await mine(visitor)).prefill).toBeNull();
  expect(admit).toHaveBeenCalledExactlyOnceWith({
    event_id: event.id,
    user_id: second,
    duties: ["guest"],
  });
  expect(await row()).toMatchObject({ status: "claimed", applications: [] });
  await expect(approve(chosen.id)).rejects.toMatchObject({ code: "conflict" });
});

it("错误、正确、已归属的学号都给同一个中性提示和本人核对号，不能通过 mine 试出别人的资料", async () => {
  const { submit, mine, approve, row } = await applications();
  const wrong = await submit(visitor, "NO-SUCH-ID");
  expect(wrong).toMatchObject({ state: "awaiting", prefill: null, admitted: false });
  expect(await mine(visitor)).toEqual({ state: "awaiting", prefill: null });
  expect((await row()).applications).toHaveLength(0);
  expect(await submit(visitor)).toEqual(wrong);
  expect(await mine(visitor)).toEqual({ state: "awaiting", prefill: null });
  const other = await submit(second);
  expect(JSON.stringify(other)).not.toContain(wrong.reference);
  const winner = (await row()).applications.find((item) => item.reference === other.reference)!;
  await approve(winner.id);
  expect(await submit(visitor)).toEqual(wrong);
  expect(await mine(visitor)).toEqual({ state: "awaiting", prefill: null });
});

it("重复提交幂等。逐人拒绝不影响其它人，旧决定、名单行号和其他活动都不能处理新申请", async () => {
  const { submit, reject, approve, row, admit } = await applications();
  const other = await applications();
  const first = await submit(visitor);
  const original = (await row()).applications[0]!;
  expect(await submit(visitor)).toEqual(first);
  expect((await row()).applications).toEqual([original]);
  await submit(second);
  await reject(original.id);
  const remaining = await row();
  expect(remaining.applications).toHaveLength(1);
  await expect(approve(original.id)).rejects.toMatchObject({ code: "conflict" });
  await expect(other.reject(remaining.applications[0]!.id)).rejects.toMatchObject({
    code: "conflict",
  });
  await expect(reject(remaining.id)).rejects.toMatchObject({ code: "conflict" });
  await submit(visitor);
  expect((await row()).applications.some((item) => item.id === original.id)).toBe(false);
  expect(admit).not.toHaveBeenCalled();
});

it("两名同学同时被批准，两个实例只提交一次归属和一次嘉宾入场", async () => {
  const { submit, peer, event, row, admit, overview, approve } = await applications();
  await Promise.all([submit(visitor), submit(second)]);
  const [a, b] = (await row()).applications;
  const outcomes = await Promise.allSettled([approve(a!.id), peer.approve(host, event.id, b!.id)]);
  expect(outcomes.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(outcomes.filter((result) => result.status === "rejected")).toHaveLength(1);
  expect(admit).toHaveBeenCalledOnce();
  expect(await overview()).toMatchObject({ total: 1, claimed: 1, awaiting: 0 });
});

it("仅预填时审批也只完成归属，错误或过期的申请标识不放行", async () => {
  const { submit, approve, row, admit, mine } = await applications(false);
  await submit(visitor);
  await expect(approve(randomUUID())).rejects.toMatchObject({ code: "conflict" });
  const id = (await row()).applications[0]!.id;
  await approve(id);
  expect(await mine(visitor)).toMatchObject({ state: "claimed" });
  expect(admit).not.toHaveBeenCalled();
});

it("学号申请不能挡住更强的本人核验。其他账户也不能通过遗留申请夺回归属", async () => {
  const { submit, approve, row, admit, peer, event } = await applications();
  await submit(visitor);
  const stale = (await row()).applications[0]!.id;
  await submit(second);
  expect(await peer.claim(second, claimEmail)).toMatchObject({ state: "claimed", admitted: true });
  expect((await row()).applications).toEqual([]);
  await expect(approve(stale)).rejects.toMatchObject({ code: "conflict" });
  expect(admit).toHaveBeenCalledExactlyOnceWith({
    event_id: event.id,
    user_id: second,
    duties: ["guest", "judge", "staff"],
  });
});

it("审批遇到实际拒绝不清空其它申请，管理者可改核对下一份", async () => {
  const { submit, row, approve, admit } = await applications();
  await submit(visitor);
  await submit(second);
  const [a, b] = (await row()).applications;
  admit.mockRejectedValueOnce(new AppError("forbidden", "已移出"));
  await expect(approve(a!.id)).rejects.toMatchObject({ code: "forbidden" });
  expect((await row()).applications).toHaveLength(2);
  await approve(b!.id);
  expect((await row()).applications).toHaveLength(0);
});

it("注销只清本人申请，满 30 天后即使仍待汇总，普通接口也不再返回申请", async () => {
  const { submit, event, service, mine, advance, overview } = await applications();
  const wrong = randomUUID();
  await submit(visitor);
  await submit(second);
  await submit(wrong, "NONE");
  await eraseRosterUser(db, visitor);
  expect((await overview()).awaiting).toBe(1);
  expect((await mine(visitor)).state).toBeNull();
  event.ends_at = now;
  advance(30 * 86400_000 - 1);
  await service.sweep();
  expect((await overview()).awaiting).toBe(1);
  advance(1);
  await service.sweep();
  await expect(overview()).rejects.toMatchObject({ code: "gone" });
  await expect(mine(second)).rejects.toMatchObject({ code: "gone" });
  await expect(mine(wrong)).rejects.toMatchObject({ code: "gone" });
});
