import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { RegistrationMine, RegistrationSubmissions } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { entries, registrationChecks } from "../src/db";
import { consumeCorrection, releaseCorrection, reserveCorrection } from "../src/forms/checks";
import { beginRegistration, finishRegistration } from "../src/forms/eligibility";
import { rosterTransaction } from "../src/service/locking";
import {
  manager,
  member,
  owner,
  secondId,
  submission,
  text,
  writing,
} from "./fixtures/registration-form";
import { change, fixture } from "./fixtures/registration-form-api";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;

beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);

afterAll(async () => memory?.pg.close());

const mine = "/mine";
const submit = "/mine/submit";
const draft = "/mine/draft";
const first = { ...submission, answers: [writing] };
const entry = { ...writing, value: "纸桥结构展" };
const corrected = {
  version: 1,
  submission_id: secondId,
  correction_of: first.submission_id,
  answers: [entry],
};

async function declined() {
  const api = fixture(db);
  api.event.join_policy = "approval";
  await api.edit({ ...change, questions: [text] });
  expect((await api.request("POST", submit, { body: first })).status).toBe(200);
  api.states.set(owner.user_id, "left");
  return api;
}

it("名单直通时选答不挡入场，已入场者无需邀请可补填未交的当前版本", async () => {
  const { event, request, edit, states, complete, signups } = fixture(db);
  event.join_policy = "roster";
  await edit({ ...change, questions: [{ ...text, required: false }] });
  expect(await complete()).toBe(true);
  states.set(owner.user_id, "active");
  const read = () => request("GET", mine, { invite: null });
  expect(await (await read()).json()).toMatchObject({ complete: true, sheet: null });
  const body = { version: 1, answers: [writing] };
  expect((await request("PUT", draft, { invite: null, body })).status).toBe(200);
  expect(await (await read()).json()).toMatchObject({ sheet: { status: "draft" } });
  expect((await request("POST", submit, { invite: null, body: first })).status).toBe(200);
  const saved = RegistrationMine.parse(await (await read()).json());
  expect(saved).toMatchObject({ sheet: { status: "submitted", answers: [writing] } });
  expect(saved).not.toHaveProperty("correction_of");
  expect((await request("POST", submit, { body: corrected })).status).toBe(403);
  expect(signups.admit).not.toHaveBeenCalled();
});

it("未通过的本人明确补正，旧包、其他窗口或旧草稿不覆盖，管理者只看一份", async () => {
  const { request, states, signups, complete } = await declined();
  const read = await request("GET", mine);
  expect(RegistrationMine.parse(await read.json())).toMatchObject({
    correction_of: first.submission_id,
    sheet: { status: "submitted", answers: [writing] },
  });
  const send = (body: unknown) => request("POST", submit, { body });
  expect((await send({ ...corrected, answers: [] })).status).toBe(422);
  expect((await send({ ...corrected, correction_of: undefined })).status).toBe(409);
  expect((await send({ ...corrected, correction_of: randomUUID() })).status).toBe(409);
  expect((await request("PUT", draft, { body: { version: 1, answers: [entry] } })).status).toBe(
    409,
  );
  expect(await (await send(corrected)).json()).toEqual({ replayed: false });
  expect(await (await send(corrected)).json()).toEqual({ replayed: true });
  expect((await send({ ...corrected, submission_id: randomUUID() })).status).toBe(409);
  expect((await send(first)).status).toBe(409);
  states.set(owner.user_id, "pending");
  expect(await (await send(corrected)).json()).toEqual({ replayed: true });
  const review = await request("GET", "/answers", { user: manager.user_id });
  expect(RegistrationSubmissions.parse(await review.json()).items).toEqual([
    { user_id: owner.user_id, answers: [entry] },
  ]);
  expect(await complete()).toBe(true);
  expect(signups.admit).not.toHaveBeenCalled();
});

it("未解禁不读写，其他人、无邀请、未报名、待审和已入场都不能用旧号补正", async () => {
  const { request, states } = await declined();
  expect((await request("GET", mine, { invite: null })).status).toBe(404);
  expect((await request("POST", submit, { invite: null, body: corrected })).status).toBe(404);
  states.set(member.user_id, "left");
  const other = { user: member.user_id };
  expect((await request("POST", submit, { ...other, body: corrected })).status).toBe(409);
  expect(await (await request("GET", mine, other)).json()).toMatchObject({ sheet: null });
  for (const state of [undefined, "pending", "active", "removed"]) {
    if (state) states.set(owner.user_id, state);
    else states.delete(owner.user_id);
    const current = await request("GET", mine);
    if (state === "removed") expect(current.status).toBe(403);
    else expect(await current.json()).not.toHaveProperty("correction_of");
    expect((await request("POST", submit, { body: corrected })).status).toBe(403);
  }
});

it("曾入场再退出不能补正，已交旧版和停止报名后的历史只读", async () => {
  const { request, signups, event, edit } = await declined();
  const former = {
    event_id: event.id,
    role: "member",
    duties: [],
    state: "left",
    joined_at: "2027-03-08T02:00:00Z",
  } as const;
  const lookup = vi
    .spyOn(signups, "membership")
    .mockResolvedValue({ member: { ...former, duties: [] } });
  expect(await (await request("GET", mine)).json()).not.toHaveProperty("correction_of");
  expect((await request("POST", submit, { body: corrected })).status).toBe(403);
  lookup.mockRestore();
  event.admissions_closed = true;
  expect(await (await request("GET", mine)).json()).not.toHaveProperty("correction_of");
  expect((await request("POST", submit, { body: corrected })).status).toBe(409);
  event.admissions_closed = false;
  await edit({ ...change, version: 1, questions: [text] });
  expect((await request("POST", submit, { body: corrected })).status).toBe(409);
  const old = await (await request("GET", "/mine?version=1")).json();
  expect(old).not.toHaveProperty("correction_of");
  expect(old).toMatchObject({ sheet: { answers: [writing] } });
});

it("入场核验期间拒绝补正，等锁时变为待审也不覆盖", async () => {
  const { request, event, signups } = await declined();
  const held = await beginRegistration(db, { event_id: event.id, user_ids: [owner.user_id] });
  const send = () => request("POST", submit, { body: corrected });
  expect((await send()).status).toBe(409);
  await finishRegistration(db, { token: held.token });
  const identity = { event_id: event.id, role: "member" as const, duties: [], joined_at: null };
  vi.spyOn(signups, "membership")
    .mockResolvedValueOnce({ member: { ...identity, state: "left" } })
    .mockResolvedValue({ member: { ...identity, state: "pending" } });
  expect((await send()).status).toBe(403);
  expect(await (await request("GET", mine)).json()).toMatchObject({
    sheet: { answers: [writing] },
  });
});

it("补正时也要本人确认名单建议，不会自动填入", async () => {
  const { request, edit, event, states } = fixture(db);
  const questions = [{ ...text, prefill_field: "name" }];
  await edit({ ...change, questions });
  await request("POST", submit, { body: first });
  states.set(owner.user_id, "left");
  await db.insert(entries).values({
    eventId: event.id,
    identityKey: "fictional",
    prefill: { name: entry.value },
    status: "claimed",
    claimedBy: owner.user_id,
  });
  expect(await (await request("GET", mine)).json()).toMatchObject({
    prefill: [entry],
    sheet: { answers: [writing] },
  });
  expect((await request("POST", submit, { body: corrected })).status).toBe(422);
  const body = { ...corrected, confirm_prefill: true };
  expect((await request("POST", submit, { body })).status).toBe(200);
});

it("补正复核期间另一窗口已完成入场，旧复核结果失效，重新核对后可恢复", async () => {
  const { request, event, signups } = await declined();
  const identity = {
    event_id: event.id,
    role: "member" as const,
    duties: [],
    state: "left",
    joined_at: null,
  };
  const original = signups.membership;
  vi.spyOn(signups, "membership")
    .mockImplementationOnce(original)
    .mockImplementationOnce(async () => {
      const batch = await beginRegistration(db, { event_id: event.id, user_ids: [owner.user_id] });
      expect(batch.eligible).toEqual([owner.user_id]);
      await finishRegistration(db, { token: batch.token });
      return { member: identity };
    });
  const send = () => request("POST", submit, { body: corrected });
  expect((await send()).status).toBe(409);
  expect(await (await request("GET", mine)).json()).toMatchObject({
    sheet: { answers: [writing] },
  });
  expect((await send()).status).toBe(200);
});

it("补正遇到身份服务故障原卷不变，恢复后外部不能凭场次编号释放补正标记", async () => {
  const { request, event, signups } = await declined();
  const original = signups.membership;
  vi.spyOn(signups, "membership")
    .mockImplementationOnce(original)
    .mockRejectedValueOnce(new Error("虚构服务暂不可用"))
    .mockImplementationOnce(original)
    .mockImplementationOnce(original)
    .mockImplementationOnce(async (user) => {
      await finishRegistration(db, { token: event.id });
      return original(user);
    });
  const send = () => request("POST", submit, { body: corrected });
  expect((await send()).status).toBe(503);
  expect(await (await request("GET", mine)).json()).toMatchObject({
    sheet: { answers: [writing] },
  });
  expect((await send()).status).toBe(200);
});

it("两人同时补正各自的答卷，过期的请求不能写入或抢走后来者的操作", async () => {
  const { request, event, signups, states } = await declined();
  const other = { user: member.user_id };
  await request("POST", submit, { ...other, body: first });
  states.set(member.user_id, "left");
  const replacement = { ...writing, value: "折纸龙舟" };
  const sendOther = () =>
    request("POST", submit, {
      ...other,
      body: { ...corrected, answers: [replacement] },
    });
  const original = signups.membership;
  vi.spyOn(signups, "membership")
    .mockImplementationOnce(original)
    .mockImplementationOnce(async (user) => {
      expect((await sendOther()).status).toBe(409);
      await db
        .update(registrationChecks)
        .set({ until: new Date(0) })
        .where(eq(registrationChecks.eventId, event.id));
      expect((await sendOther()).status).toBe(200);
      return original(user);
    });
  expect((await request("POST", submit, { body: corrected })).status).toBe(409);
  expect(await (await request("GET", mine)).json()).toMatchObject({
    sheet: { answers: [writing] },
  });
  expect(await (await request("GET", mine, other)).json()).toMatchObject({
    sheet: { answers: [replacement] },
  });
});

it("先前复核过期后再返回，提交与失败清理都不能误用新复核的标记", async () => {
  const eventId = randomUUID();
  const reserve = () => rosterTransaction({ db }, eventId, (tx) => reserveCorrection(tx, eventId));
  const consume = (stamp: string) =>
    rosterTransaction({ db }, eventId, (tx) => consumeCorrection(tx, eventId, stamp));
  const first = await reserve();
  await db
    .update(registrationChecks)
    .set({ until: new Date(0) })
    .where(eq(registrationChecks.eventId, eventId));
  const next = await reserve();
  expect(next).not.toBe(first);
  await expect(consume(first)).rejects.toMatchObject({ code: "conflict" });
  expect(await releaseCorrection(db, eventId, first)).toEqual([]);
  await expect(consume(next)).resolves.toBeUndefined();
});
