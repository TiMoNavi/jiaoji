import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import type { RosterClaim, RosterImport } from "@jiaoji/schema";
import { afterAll, beforeAll, expect, it } from "vitest";
import { claimEmail, enrollmentFixture, host, second, visitor } from "./fixtures/enrollment";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

const phone = "13800000011";
const email = "fictional@example.invalid";
const csv =
  "name,phone,email,student,duty\n虚构安," + phone + "," + email + ",0001,嘉宾、评委、工作人员";
const applicant = randomUUID();

async function participants(method: RosterClaim["method"]) {
  const fixture = enrollmentFixture(db, "approval", {
    async digest({ phones, emails }) {
      return { phones, emails };
    },
    async verified({ user_id }) {
      if (user_id === visitor || user_id === second) return { phones: [phone], emails: [email] };
      return { phones: [], emails: [] };
    },
  });
  const input: RosterImport = {
    filename: "fictional.csv",
    content: Buffer.from(csv).toString("base64"),
    methods: [method],
    informed: true,
    mapping: { name: "name", phone: "phone", email: "email", student: "student_id", duty: "duty" },
  };
  await fixture.importRows(input);
  const claim = (userId: string, options: Partial<RosterClaim> = {}) =>
    fixture.service.claim(userId, { ...claimEmail, method, ...options });
  const issue = async () =>
    (await fixture.service.credentials(host, fixture.event.id, method === "link" ? "link" : "code"))
      .items[0]!.secret;
  return { ...fixture, claim, issue };
}

const denied = { state: "not_found", prefill: null, admitted: false };

it.each(["phone", "email"] as const)(
  "%s 只接受本人的已验证标识，错误账号拿不到资料",
  async (method) => {
    const { claim, event, admit } = await participants(method);
    expect(await claim(applicant, { secret: phone, student_id: "0001" })).toMatchObject(denied);
    expect(await claim(visitor)).toMatchObject({
      state: "claimed",
      admitted: true,
      prefill: { name: "虚构安" },
    });
    expect(await claim(second)).toMatchObject(denied);
    expect(admit).toHaveBeenCalledExactlyOnceWith({
      event_id: event.id,
      user_id: visitor,
      duties: ["guest", "judge", "staff"],
    });
  },
);

it.each(["student_code", "link"] as const)(
  "%s 换发后旧值不能用，重放不得抢占，已核验账号也不能拿错误凭证通过",
  async (method) => {
    const { claim, issue, event, admit, states, overview } = await participants(method);
    const old = await issue(),
      current = await issue();
    const input = { student_id: "0001", secret: current };
    expect(await claim(visitor, { ...input, secret: "" })).toMatchObject(denied);
    expect(await claim(visitor, { ...input, secret: old })).toMatchObject(denied);
    if (method === "student_code")
      expect(await claim(visitor, { ...input, student_id: "1" })).toMatchObject(denied);
    expect(await claim(visitor, input)).toMatchObject({
      state: "claimed",
      admitted: true,
      prefill: { name: "虚构安" },
    });
    expect(await claim(second, input)).toMatchObject(denied);
    expect(await claim(visitor, input)).toMatchObject({ state: "claimed", admitted: true });
    expect(admit).toHaveBeenCalledExactlyOnceWith({
      event_id: event.id,
      user_id: visitor,
      duties: ["guest", "judge"],
    });
    states.set(visitor, "left");
    expect(await claim(visitor, { ...input, secret: old })).toMatchObject(denied);
    expect(admit).toHaveBeenCalledTimes(1);
    expect((await overview()).claimed).toBe(1);
  },
);

it("不同活动、不同核验方式的个人链接不能互换，核对号不能当作凭证", async () => {
  const first = await participants("link"),
    other = await participants("link");
  const secret = await first.issue();
  await other.issue();
  expect(await other.claim(visitor, { secret })).toMatchObject(denied);
  expect(await first.claim(visitor, { secret: "ABCD-1234-FE12" })).toMatchObject(denied);
  await expect(
    first.claim(visitor, { method: "student_code", secret, student_id: "0001" }),
  ).rejects.toMatchObject({ code: "forbidden" });
});
