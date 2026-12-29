/**
 * 名单（18 第 2 节）：roster 服务只连自己的表；入场问 event，摘要问 identity，资料写进 profile。
 */
import { type Db } from "@jiaoji/db";
import { hostRole, roleStatements } from "@jiaoji/db/roles";
import { createTestDb } from "@jiaoji/db/testing";
import { events } from "@jiaoji/event/db";
import { eventMembers } from "@jiaoji/signup/db";
import { createEventApi } from "@jiaoji/event/public";
import { createSignupApi, localSignups } from "./support/local/events";
import { localCards } from "./support/local/identity";
import { createEventService } from "@jiaoji/event/service";
import { createIdentityApi } from "@jiaoji/identity/account/public";
import { identifierDigest } from "@jiaoji/identity/auth/logto";
import { identities, users } from "@jiaoji/identity/db";
import { createOnboarding } from "@jiaoji/onboarding/public";
import { createRosterApi } from "@jiaoji/roster/public";
import { createRosterService, type RosterService } from "@jiaoji/roster/service";
import { readSheet } from "@jiaoji/roster/sheet";
import { EMPTY_EVENT_INFO, type RosterImport } from "@jiaoji/schema";
import { memoryRateLimiter } from "@jiaoji/service-kit";
import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const KEY = "k".repeat(32);

/** 不压缩的最小 xlsx */
function xlsx(files: Record<string, string>) {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    locals.push(local, Buffer.from(name), data);
    central.push(entry, Buffer.from(name));
    offset += local.length + name.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

describe("读表", () => {
  it("CSV 支持引号和换行", () => {
    const sheet = readSheet(
      "a.csv",
      Buffer.from('\uFEFF姓名,简介\r\n张三,"做过 ""A"",\n和 B"\r\n,\r\n'),
    );
    expect(sheet).toEqual({ columns: ["姓名", "简介"], rows: [["张三", '做过 "A",\n和 B']] });
  });

  it("CSV 认得 GBK", () => {
    // “姓名\n张三”的 GBK 字节
    const bytes = Buffer.from([0xd0, 0xd5, 0xc3, 0xfb, 0x0a, 0xd5, 0xc5, 0xc8, 0xfd]);
    expect(readSheet("a.csv", bytes).rows).toEqual([["张三"]]);
  });

  it("xlsx 读共享字符串和数字，空单元格不错位", () => {
    const bytes = xlsx({
      "xl/sharedStrings.xml":
        "<sst><si><t>姓名</t></si><si><t>学号</t></si><si><t>张&amp;三</t></si></sst>",
      "xl/worksheets/sheet1.xml":
        '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>' +
        '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="C2"><v>20260001</v></c></row></sheetData></worksheet>',
    });
    expect(readSheet("a.xlsx", bytes)).toEqual({
      columns: ["姓名", "", "学号"],
      rows: [["张&三", "", "20260001"]],
    });
  });

  it("旧版 xls 不收", () => {
    expect(() => readSheet("a.xls", Buffer.from("x"))).toThrow("只支持");
  });
});

let core: Awaited<ReturnType<typeof createTestDb>>;
let own: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
let accounts: Db;
let service: RosterService;
let eventService: ReturnType<typeof createEventService>;
let onboarding: ReturnType<typeof createOnboarding>;
const [host, ming, hong, stranger] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
let eventId: string;
const code = "ABCD2345";

const csv = [
  "姓名,手机号,学号,角色,学院,能提供",
  "王小明,13800000001,S001,评委,计算机学院,前端、设计",
  "李小红,,S002,嘉宾,,",
  "赵工,13800000003,,工作人员,,",
  "错号,123,S009,,,",
  "主办,13800000009,S010,主办方,,",
].join("\n");
const upload = (methods: RosterImport["methods"]): RosterImport => ({
  filename: "名单.csv",
  content: Buffer.from(csv).toString("base64"),
  mapping: {
    姓名: "name",
    手机号: "phone",
    学号: "student_id",
    角色: "duty",
    学院: "org",
    能提供: "offer",
  },
  methods,
  informed: true,
});
const member = async (userId: string) =>
  (
    await db
      .select()
      .from(eventMembers)
      .where(and(eq(eventMembers.eventId, eventId), eq(eventMembers.userId, userId)))
  )[0];

async function prepareServices() {
  core = await createTestDb();
  own = await createTestDb();
  db = own.db as unknown as Db;
  accounts = core.db as unknown as Db;
  await accounts.insert(users).values(
    [host, ming, hong, stranger].map((id, i) => ({
      id,
      displayName: ["主办", "小明", "小红", "路人"][i]!,
      handle: `r${id.slice(0, 8)}`,
    })),
  );
  await accounts.insert(identities).values({
    userId: ming,
    provider: "phone",
    subject: identifierDigest(KEY, "phone", "+8613800000001"),
    verifiedAt: new Date(),
  });
  await createSampleEvent();
  for (const statement of roleStatements) await own.pg.exec(statement);
  await own.pg.exec("SET ROLE " + hostRole("event"));
  connectServices();
}

async function createSampleEvent() {
  const [event] = await db
    .insert(events)
    .values({
      info: {
        ...EMPTY_EVENT_INFO,
        title: "黑客松",
        description: "河岸的纸桥共创",
        starts_at: "2098-02-01T01:00:00Z",
        ends_at: "2098-02-02T01:00:00Z",
        location: "河岸一楼",
      },
      status: "published",
      inviteCode: code,
      joinPolicy: "approval",
      createdBy: host,
    })
    .returning();
  eventId = event!.id;
  await db
    .insert(eventMembers)
    .values({ eventId, userId: host, role: "organizer", state: "active" });
}

function connectServices() {
  eventService = createEventService(
    db,
    () => new Date(),
    undefined,
    { conversations: async () => ({ conversations: [] }) } as never,
    localSignups(db),
    localCards(accounts),
    createRosterApi(own.db as unknown as Db),
  );
  onboarding = createOnboarding(accounts);
  service = createRosterService(own.db as unknown as Db, {
    events: createEventApi(eventService),
    signups: createSignupApi(db),
    identity: createIdentityApi(accounts, async () => null, KEY),
    onboarding: {
      onboarding: ({ user_id }) => onboarding.get(user_id),
      saveOnboarding: ({ user_id, data }) => onboarding.save(user_id, data, new Date()),
    },
    attempts: memoryRateLimiter({ limit: 3, windowMs: 3600_000 }),
  });
}

async function verifyOrganizer() {
  await expect(service.overview(ming, eventId)).rejects.toThrow("活动不存在");
  await expect(service.import(ming, eventId, upload(["phone"]))).rejects.toThrow();
}

async function previewColumns() {
  const preview = await service.preview(host, eventId, "名单.csv", upload(["phone"]).content);
  expect(preview.total).toBe(5);
  expect(preview.suggested).toMatchObject({ 姓名: "name", 手机号: "phone", 学号: "student_id" });
}

async function checkImport() {
  const first = await service.import(host, eventId, upload(["phone", "student"]));
  expect(first).toMatchObject({ added: 3, updated: 0 });
  expect(first.issues.map((issue) => issue.row)).toEqual([5, 6]);
  const again = await service.import(host, eventId, upload(["phone", "student"]));
  expect(again).toMatchObject({ added: 0, updated: 3 });
  const overview = await service.overview(host, eventId);
  expect(overview.total).toBe(3);
  expect(JSON.stringify(overview)).not.toContain("13800000001");
}

async function skipApproval() {
  const claim = await service.claim(ming, { invite_code: code, method: "phone" });
  expect(claim).toMatchObject({
    state: "claimed",
    prefill: { name: "王小明", role: "计算机学院", skills: ["前端", "设计"] },
  });
  expect(await member(ming)).toMatchObject({ state: "active", duties: ["judge"] });
  const other = await service.claim(stranger, { invite_code: code, method: "phone" });
  expect(other).toMatchObject({ state: "not_found", prefill: null });
}

async function requireManualApproval() {
  const request = (userId: string, student_id: string) =>
    service.claim(userId, { invite_code: code, method: "student", student_id });
  const first = await request(stranger, "S002");
  const wrong = await request(hong, "S999");
  const real = await request(hong, "S002");
  expect(wrong).toEqual(real);
  expect(real).toMatchObject({ state: "awaiting", prefill: null });
  expect(first.reference).not.toBe(real.reference);
  expect(await member(hong)).toBeUndefined();
  const waiting = (await service.overview(host, eventId)).entries[0]!;
  expect(waiting.status).toBe("awaiting");
  expect(waiting.applications).toHaveLength(2);
  const target = waiting.applications.find((item) => item.reference === real.reference)!;
  expect(target.claimant).toBe("小红");
  await expect(service.approve(host, eventId, waiting.id)).rejects.toMatchObject({
    code: "conflict",
  });
  await service.approve(host, eventId, target.id);
  expect(await member(hong)).toMatchObject({ state: "active", duties: ["guest"] });
  expect(await member(stranger)).toBeUndefined();
  expect((await service.mine(stranger, eventId)).prefill).toBeNull();
}

async function verifyWrongCode() {
  await service.import(host, eventId, upload(["student_code"]));
  const { items } = await service.credentials(host, eventId, "code");
  const staff = items.find((item) => item.name === "赵工");
  expect(staff).toBeDefined();
  const guess = () =>
    service.claim(randomUUID(), {
      invite_code: code,
      method: "student_code",
      student_id: "S001",
      secret: "WRONG",
    });
  expect((await guess()).state).toBe("not_found");
  const tries = () =>
    service.claim(stranger, { invite_code: code, method: "student_code", secret: "x" });
  await tries();
  await tries();
  await expect(tries()).rejects.toThrow("次数太多");
}

async function verifyMethod() {
  await expect(service.claim(stranger, { invite_code: code, method: "phone" })).rejects.toThrow(
    "没有开",
  );
}

async function verifyPrefill() {
  await onboarding.save(
    ming,
    { name: "明明", role: "", skills: [], interests: [], material: "" },
    new Date(),
  );
  const { prefill } = await service.mine(ming, eventId);
  await service.confirm(ming, eventId, prefill!);
  expect((await onboarding.get(ming)).profile).toMatchObject({
    name: "明明",
    role: "计算机学院",
    skills: ["前端", "设计"],
  });
}

async function preserveMembers() {
  await service.destroy(host, eventId);
  expect((await service.overview(host, eventId)).total).toBe(0);
  expect(await member(ming)).toMatchObject({ state: "active" });
}

async function checkOptionalEnrollment() {
  await service.import(host, eventId, { ...upload(["phone"]), admits: false });
  await service.configure(host, eventId, { admits: false });
  const person = randomUUID();
  await accounts
    .insert(users)
    .values({ id: person, displayName: "赵工", handle: "r" + person.slice(0, 8) });
  await accounts.insert(identities).values({
    userId: person,
    provider: "phone",
    subject: identifierDigest(KEY, "phone", "+8613800000003"),
    verifiedAt: new Date(),
  });
  const claim = () => service.claim(person, { invite_code: code, method: "phone" });
  expect(await claim()).toMatchObject({
    state: "claimed",
    admitted: false,
    prefill: { name: "赵工" },
  });
  expect(await member(person)).toBeUndefined();
  await service.configure(host, eventId, { admits: true });
  expect(await claim()).toMatchObject({ state: "claimed", admitted: true });
  expect(await member(person)).toMatchObject({ state: "active", duties: [] });
}

async function requireVerification() {
  await eventService.update(host, eventId, { join_policy: "roster" });
  await expect(service.configure(host, eventId, { admits: false })).rejects.toMatchObject({
    code: "conflict",
  });
  expect((await service.lookup(code)).admits).toBe(true);
  await expect(createSignupApi(db).join({ user_id: stranger, code })).rejects.toThrow("名单");
  expect(await member(stranger)).toBeUndefined();
  await expect(service.destroy(host, eventId)).rejects.toMatchObject({ code: "conflict" });
  await eventService.update(host, eventId, { join_policy: "approval" });
}

describe("名单", { timeout: 30_000 }, () => {
  beforeAll(prepareServices, 90_000);
  afterAll(async () => {
    await core?.pg.close();
    await own?.pg.close();
  });
  it("只有主办方能看和导入", verifyOrganizer);

  it("预览猜好列名", previewColumns);

  it("导入：坏行和主办方身份单独报出，再导一次只更新", checkImport);

  it("手机号对上直接入场，带上角色，不走审批", skipApproval);

  it("只凭学号要主办方确认；对不对回的话一样", requireManualApproval);

  it("核验码：错了认不上，试多了被限住", verifyWrongCode);

  it("没开的方式不能用", verifyMethod);

  it("确认后的资料只补空着的部分", verifyPrefill);

  it("仅填资料时不入场。改为直通后重试可入场，但不补授旧职责", checkOptionalEnrollment);
  it("仅名单场次拒绝普通加入、只填资料和删除唯一名单", requireVerification);
  it("删除名单不影响已经入场的人", preserveMembers);
});
