import { randomUUID } from "node:crypto";
import { outbox, type Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { AppError } from "@jiaoji/server";
import { afterAll, beforeAll, expect, it } from "vitest";
import { RosterOverview } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { entries, registrationClearances, registrationForms } from "../src/db";
import { eraseRosterUser } from "../src/public";
import { text } from "./fixtures/registration-form";
import { input, serviceFixture } from "./fixtures/registration-form-service";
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

async function expectChanges(eventId: string, count: number) {
  const messages = await db
    .select({ topic: outbox.topic, key: outbox.key, payload: outbox.payload })
    .from(outbox)
    .where(eq(outbox.key, eventId));
  const change = { topic: "event.roster.changed", key: eventId, payload: { event_id: eventId } };
  expect(messages).toEqual(Array.from({ length: count }, () => change));
}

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
  expect(await mine(visitor)).toEqual({ state: "awaiting", prefill: null });
  expect(admit).toHaveBeenCalledExactlyOnceWith({
    event_id: event.id,
    user_id: second,
    duties: ["guest"],
  });
  expect(await row()).toMatchObject({ status: "claimed", applications: [] });
  await expect(approve(chosen.id)).rejects.toMatchObject({ code: "conflict" });
});

it("错误、正确、已归属的学号都给同一个中性提示和本人核对号，不能通过 mine 试出别人的资料", async () => {
  const { submit, mine, approve, row, event } = await applications();
  event.join_policy = "roster";
  const wrong = await submit(visitor, "NO-SUCH-ID");
  expect(wrong).toMatchObject({ state: "awaiting", prefill: null, admitted: false });
  expect(await mine(visitor)).toEqual({ state: "awaiting", prefill: null });
  expect((await row()).applications).toHaveLength(0);
  await expectChanges(event.id, 0);
  expect(await submit(visitor)).toEqual(wrong);
  expect(await submit(visitor)).toEqual(wrong);
  await expectChanges(event.id, 1);
  expect(await mine(visitor)).toEqual({ state: "awaiting", prefill: null });
  const other = await submit(second);
  expect(JSON.stringify(other)).not.toContain(wrong.reference);
  const winner = (await row()).applications.find((item) => item.reference === other.reference)!;
  await approve(winner.id);
  expect(await submit(visitor)).toEqual(wrong);
  expect(await mine(visitor)).toEqual({ state: "awaiting", prefill: null });
  await expectChanges(event.id, 3);
});

it("同名两份并发核对只成功一份，待补答保留原申请，不能重复核对或换人", async () => {
  const { event, submit, approve, peer, admit, row, overview, states, reject } =
    await applications();
  event.join_policy = "roster";
  await db.insert(registrationForms).values({
    eventId: event.id,
    enabled: true,
    version: 1,
    questions: [text],
  });
  const first = await submit(visitor);
  await submit(second);
  const [a, b] = (await row()).applications;
  const results = await Promise.allSettled([approve(a!.id), peer.approve(host, event.id, b!.id)]);
  expect(results.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
  const current = await row();
  expect(current.applications.map((item) => item.claimant)).toEqual(["同名禾", "同名禾"]);
  const verified = current.applications.find((item) => item.verified_pending_form)!;
  const waiting = current.applications.find((item) => !item.verified_pending_form)!;
  expect([a!.id, b!.id].sort()).toEqual([verified.id, waiting.id].sort());
  expect(await overview()).toMatchObject({ awaiting: 1, claimed: 0 });
  await expect(approve(verified.id)).rejects.toMatchObject({ code: "conflict" });
  await expect(approve(waiting.id)).rejects.toMatchObject({ code: "conflict" });
  states.set(waiting.reference === first.reference ? visitor : second, "active");
  await expect(approve(waiting.id)).rejects.toMatchObject({ code: "conflict" });
  await expectChanges(event.id, 3);
  await reject(waiting.id);
  expect(await overview()).toMatchObject({ awaiting: 0, claimed: 0 });
  expect((await row()).applications).toEqual([verified]);
  await expectChanges(event.id, 4);
  expect(admit).not.toHaveBeenCalled();
});

async function withForm() {
  const fixture = serviceFixture(db);
  const { event, service, peer, overview } = fixture;
  event.join_policy = "roster";
  expect((await fixture.edit()).status).toBe(200);
  await fixture.importRows(upload(["student", "student_code"]));
  const apply = (user = visitor) => service.claim(user, claimStudent);
  const approve = (id: string) => peer.approve(host, event.id, id);
  const reject = (id: string) => peer.reject(host, event.id, id);
  const pending = async () => (await overview()).entries[0]!.applications;
  return { ...fixture, apply, approve, reject, pending };
}

const missingAnswers = { code: "conflict", details: { registration_required: true } };

it("本人换核验码或申请另一行均不覆盖人工核验，原核对能撤销", async () => {
  const { event, service, importRows, apply, pending, approve, overview, reject, mine } =
    await withForm();
  await apply();
  const first = (await pending())[0]!;
  await approve(first.id);
  const { items } = await service.credentials(host, event.id, "code");
  const code = { ...claimStudent, method: "student_code" as const, secret: items[0]!.secret };
  await expect(service.claim(visitor, code)).rejects.toMatchObject(missingAnswers);
  expect(await pending()).toEqual([{ ...first, verified_pending_form: true }]);
  await expectChanges(event.id, 2);
  await importRows(upload(["student", "student_code"], true, "虚构禾,he@example.invalid,S002,"));
  await service.claim(visitor, { ...claimStudent, student_id: "S002" });
  const other = (await overview()).entries.find((entry) => entry.student_id === "S002")!;
  await expect(approve(other.applications[0]!.id)).rejects.toMatchObject({ code: "conflict" });
  expect(await (await mine()).json()).toMatchObject({ prefill: input.answers });
  await expectChanges(event.id, 4);
  await reject(first.id);
  expect(await (await mine()).json()).toMatchObject({ prefill: [] });
});

it("重导、换用途或删除只在改变管理页时刷新，失败的变更随事务回滚", async () => {
  const { event, apply, approve, pending, configure, importRows, overview, service } =
    await withForm();
  await apply();
  await approve((await pending())[0]!.id);
  await importRows(upload(["student", "student_code"]));
  await expect(configure(false)).rejects.toMatchObject({ code: "conflict" });
  await expectChanges(event.id, 2);
  expect((await pending())[0]!.verified_pending_form).toBe(true);
  event.join_policy = "approval";
  await configure(false);
  await configure(false);
  expect((await overview()).awaiting).toBe(1);
  await expectChanges(event.id, 3);
  await importRows(upload(["student"], true, "虚构禾,he@example.invalid,S001,"));
  expect(await pending()).toEqual([]);
  await expectChanges(event.id, 4);
  await service.destroy(host, event.id);
  await service.destroy(host, event.id);
  await expectChanges(event.id, 5);
});

it("更新消息写入失败，拒绝或核验都不改变原申请", async () => {
  const { event, apply, approve, pending, reject } = await withForm();
  await apply();
  const first = (await pending())[0]!;
  await memory.pg.exec(
    "alter table shared.outbox add constraint roster_offline check (topic <> 'event.roster.changed') not valid",
  );
  try {
    await expect(approve(first.id)).rejects.toThrow();
    await expect(reject(first.id)).rejects.toThrow();
    await expect(apply(second)).rejects.toThrow();
  } finally {
    await memory.pg.exec("alter table shared.outbox drop constraint roster_offline");
  }
  expect(await pending()).toEqual([first]);
  await expectChanges(event.id, 1);
});

it("核验后本人重试不重复发消息，撤销后清掉预填，可重新申请，答完由本人确认入场", async () => {
  const { event, apply, pending, approve, reject, submit, mine, admit, overview } =
    await withForm();
  await apply();
  const first = (await pending())[0]!;
  await approve(first.id);
  expect(await overview()).toMatchObject({ awaiting: 0, claimed: 0 });
  expect(await pending()).toEqual([{ ...first, verified_pending_form: true }]);
  expect(await (await mine()).json()).toMatchObject({ prefill: input.answers });
  await expect(apply()).rejects.toMatchObject(missingAnswers);
  await expectChanges(event.id, 2);
  await reject(first.id);
  await expect(reject(first.id)).rejects.toMatchObject({ code: "conflict" });
  expect(await (await mine()).json()).toMatchObject({ prefill: [] });
  await expectChanges(event.id, 3);
  expect((await apply()).state).toBe("awaiting");
  const next = (await pending())[0]!;
  expect(next.id).not.toBe(first.id);
  expect(next.verified_pending_form).toBeUndefined();
  await approve(next.id);
  expect((await submit()).status).toBe(200);
  await expect(approve(next.id)).rejects.toMatchObject({ code: "conflict" });
  expect(admit).not.toHaveBeenCalled();
  await expectChanges(event.id, 5);
  expect((await apply()).admitted).toBe(true);
  expect((await apply()).admitted).toBe(true);
  expect(await pending()).toEqual([]);
  expect(admit).toHaveBeenCalledOnce();
  await expectChanges(event.id, 6);
});

it("另一人已交答卷也不能抢走核验；撤销原申请后才能核实另一人", async () => {
  const { event, apply, pending, approve, reject, submit, admit } = await withForm();
  await apply();
  const original = (await pending())[0]!;
  await approve(original.id);
  await apply(second);
  const other = (await pending()).find((item) => item.id !== original.id)!;
  expect((await submit(second)).status).toBe(200);
  await expect(approve(other.id)).rejects.toMatchObject({ code: "conflict" });
  await expectChanges(event.id, 3);
  expect(admit).not.toHaveBeenCalled();
  await reject(original.id);
  await approve(other.id);
  expect(admit).toHaveBeenCalledExactlyOnceWith({
    event_id: event.id,
    user_id: second,
    duties: ["guest"],
  });
  await expectChanges(event.id, 5);
});

it("单独核验码只开本人预填，不把同一人的学号申请标为已核对，不发送重复变更", async () => {
  const { event, service, apply, pending, mine, submit, admit, overview } = await withForm();
  await apply();
  const { items } = await service.credentials(host, event.id, "code");
  const code = { ...claimStudent, method: "student_code" as const, secret: items[0]!.secret };
  await expect(service.claim(visitor, code)).rejects.toMatchObject(missingAnswers);
  await expect(service.claim(visitor, code)).rejects.toMatchObject(missingAnswers);
  expect((await pending())[0]!.verified_pending_form).toBeUndefined();
  expect(await overview()).toMatchObject({ awaiting: 1, claimed: 0 });
  expect(await (await mine()).json()).toMatchObject({ prefill: input.answers });
  await expectChanges(event.id, 1);
  expect((await submit()).status).toBe(200);
  expect((await service.claim(visitor, code)).admitted).toBe(true);
  expect(admit).toHaveBeenCalledOnce();
  await expectChanges(event.id, 2);
});

it("旧核验与账号不一致时不认作已核对，不能读预填，概览不返回账号和核验记录", async () => {
  const { event, apply, pending, overview, mine } = await withForm();
  await apply();
  const application = (await pending())[0]!;
  const entryId = (await overview()).entries[0]!.id;
  await db.insert(registrationClearances).values({
    eventId: event.id,
    entryId,
    userId: second,
    method: "student",
    applicationId: application.id,
  });
  const view = await overview();
  expect(view.awaiting).toBe(1);
  expect(view.entries[0]!.applications).toEqual([application]);
  expect(JSON.stringify(view)).not.toContain(second);
  expect(JSON.stringify(view)).not.toContain(visitor);
  expect(await (await mine(second)).json()).toMatchObject({ prefill: [] });
  expect(await (await mine()).json()).toMatchObject({ prefill: [] });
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
  const { submit, event, mine, advance, overview } = await applications();
  const wrong = randomUUID();
  await submit(visitor);
  await submit(second);
  await submit(wrong, "NONE");
  await eraseRosterUser(db, visitor);
  expect((await overview()).awaiting).toBe(1);
  expect((await mine(visitor)).state).toBeNull();
  event.ends_at = now;
  advance(30 * 86400_000 - 1);
  expect((await overview()).awaiting).toBe(1);
  advance(1);
  await expect(overview()).rejects.toMatchObject({ code: "gone" });
  await expect(mine(second)).rejects.toMatchObject({ code: "gone" });
  await expect(mine(wrong)).rejects.toMatchObject({ code: "gone" });
});
