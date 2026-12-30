import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { users } from "@jiaoji/identity/db";
import { createOnboarding } from "@jiaoji/onboarding/public";
import { createRosterModule } from "@jiaoji/roster";
import { createRosterService } from "@jiaoji/roster/service";
import { RegistrationMine, RegistrationSubmissions } from "@jiaoji/schema";
import { createApp } from "@jiaoji/server";
import { memoryRateLimiter } from "@jiaoji/service-kit";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createEventApi, createEventModule, createSignupApi } from "./support/local/events";
import { createIdentityApi } from "./support/local/identity";

const host = randomUUID();
const guest = randomUUID();
const other = randomUUID();
const origin = "https://paper.invalid";
const authenticate = async (request: Request) => request.headers.get("X-Test-User");
const clock = () => new Date("2031-10-01T11:00:00Z");
let database: Awaited<ReturnType<typeof createTestDb>>;
let scene: ReturnType<typeof arrange>;

function arrange(db: Db) {
  const event = createEventModule(db, authenticate, origin, { clock });
  const signups = createSignupApi(db, clock);
  const drafts = createOnboarding(db);
  const roster = createRosterService(db, {
    events: createEventApi(db, event.service),
    signups,
    identity: createIdentityApi(db, authenticate, randomUUID()),
    clock,
    attempts: memoryRateLimiter({ limit: 20, windowMs: 60_000 }),
    onboarding: {
      onboarding: ({ user_id }) => drafts.get(user_id),
      saveOnboarding: ({ user_id, data }) => drafts.save(user_id, data, clock()),
    },
  });
  const forms = createRosterModule(roster, authenticate, origin);
  const { app } = createApp([event.register, forms.register]);
  return { service: event.service, signups, app };
}

beforeAll(async () => {
  database = await createTestDb();
  const db = database.db as unknown as Db;
  await db.insert(users).values(
    [host, guest, other].map((id, index) => ({
      id,
      displayName: ["主办人", "小纸", "小桥"][index]!,
      handle: "paper" + index,
    })),
  );
  scene = arrange(db);
}, 60_000);
afterAll(async () => database?.pg.close());

function request(actor: string, path: string, method: string, body?: unknown, code?: string) {
  return scene.app.request(origin + "/api" + path, {
    method,
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
      "X-Test-User": actor,
      ...(code && { "X-Invite-Code": code }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

type Workshop = { id: string; code: string; policy: "approval" | "open" };
const formPath = (id: string) => "/events/" + id + "/roster/form";

async function workshop(policy: Workshop["policy"]): Promise<Workshop> {
  const draft = await scene.service.create(host, {
    title: "纸艺工作坊",
    description: "合作搭一座纸桥",
    location: "纸艺教室",
    starts_at: "2031-10-02T09:00:00Z",
    ends_at: "2031-10-02T16:00:00Z",
    join_policy: policy,
    capacity: 1,
    waitlist_enabled: true,
  });
  const { id, code } = await scene.service.publish(host, draft.id);
  if (!code) throw new Error("发布后应有邀请码");
  const form = {
    version: 0,
    enabled: true,
    questions: [{ id: "topic", kind: "short_text", label: "想做什么", required: true }],
  };
  const saved = await request(host, formPath(id), "PUT", form);
  expect(await saved.json()).toMatchObject({ form: { version: 1 } });
  return { id, code, policy };
}

const answer = (value: string) => ({
  version: 1,
  submission_id: randomUUID(),
  answers: [{ question_id: "topic", value }],
});

const submit = ({ id, code }: Workshop, body: unknown, actor = guest) =>
  request(actor, formPath(id) + "/mine/submit", "POST", body, code);

async function mine({ id, code }: Workshop) {
  const result = await request(guest, formPath(id) + "/mine", "GET", undefined, code);
  expect(result.status).toBe(200);
  return RegistrationMine.parse(await result.json());
}

async function decide(
  { id }: Workshop,
  action: "approve" | "reject" | "remove" | "allow_reapply",
  actor = guest,
) {
  const result = await request(host, "/events/" + id + "/members/" + actor, "PATCH", { action });
  expect(result.status).toBe(204);
}

async function leave({ id }: Workshop) {
  expect((await request(guest, "/events/" + id + "/leave", "POST")).status).toBe(204);
}

async function join({ code }: Workshop, state: string, actor = guest) {
  const result = await request(actor, "/invites/" + code + "/join", "POST");
  expect(await result.json()).toEqual({ state });
}

async function enroll(event: Workshop, actor = guest) {
  const original = answer("搭纸桥");
  expect((await submit(event, original, actor)).status).toBe(200);
  await join(event, event.policy === "approval" ? "pending" : "active", actor);
  if (event.policy === "approval") await decide(event, "approve", actor);
  const { standing } = await scene.signups.standing({
    event_id: event.id,
    user_id: actor,
    verify_event: true,
  });
  expect(standing?.event?.admission_id).toBeTruthy();
  return original;
}

async function expectReadOnly(event: Workshop, original: ReturnType<typeof answer>) {
  const previous = await mine(event);
  const correction = { ...answer("折纸花"), correction_of: original.submission_id };
  const result = await submit(event, correction);
  expect(result.status).toBe(403);
  expect(previous).not.toHaveProperty("correction_of");
  expect(await mine(event)).toMatchObject({
    sheet: { status: "submitted", answers: original.answers },
  });
  const path = formPath(event.id) + "/answers?user_id=" + guest;
  const answers = await request(host, path, "GET");
  expect(RegistrationSubmissions.parse(await answers.json()).items).toEqual([
    { user_id: guest, answers: original.answers },
  ]);
}

it.each(["待审撤回", "待审被拒", "审核转候补后退出", "直接候补后退出"])(
  "曾经入场后离开，再次报名%s，持正确的原提交号也不能覆盖原卷",
  async (outcome) => {
    const event = await workshop(outcome === "直接候补后退出" ? "open" : "approval");
    const original = await enroll(event);
    await leave(event);
    if (outcome === "审核转候补后退出" || outcome === "直接候补后退出") await enroll(event, other);
    await join(event, event.policy === "approval" ? "pending" : "waitlisted");
    if (outcome === "审核转候补后退出") {
      await decide(event, "approve");
      await join(event, "waitlisted");
    }
    if (outcome === "待审被拒") await decide(event, "reject");
    else await leave(event);
    await expectReadOnly(event, original);
  },
);

it.each(["被拒", "撤回"])("首次申请%s且从未入场，本人仍可凭原提交号补正", async (outcome) => {
  const event = await workshop("approval");
  const original = answer("搭纸桥");
  expect((await submit(event, original)).status).toBe(200);
  await join(event, "pending");
  if (outcome === "被拒") await decide(event, "reject");
  else await leave(event);
  expect(await mine(event)).toMatchObject({ correction_of: original.submission_id });
  const correction = { ...answer("折纸花"), correction_of: original.submission_id };
  expect((await submit(event, correction)).status).toBe(200);
  expect(await mine(event)).toMatchObject({
    correction_of: correction.submission_id,
    sheet: { status: "submitted", answers: correction.answers },
  });
});

it.each(["退出", "移出后允许重报"])("旧场未记录入场时间，%s仍不能覆盖答卷", async (exit) => {
  const event = await workshop("approval");
  const original = await enroll(event);
  // 模拟旧记录。不能用入场日期推断资格，也不能给旧记录补一个虚构的日期。
  await database.pg.query(
    "UPDATE signup.event_members SET joined_at = null, has_joined = false WHERE event_id = $1 AND user_id = $2",
    [event.id, guest],
  );
  if (exit === "退出") await leave(event);
  else {
    await decide(event, "remove");
    await decide(event, "allow_reapply");
  }
  const account = { event_id: event.id, user_id: guest };
  expect((await scene.signups.membership(account)).member?.joined_at).toBeNull();
  await expectReadOnly(event, original);
  await join(event, "pending");
  await leave(event);
  await expectReadOnly(event, original);
});
