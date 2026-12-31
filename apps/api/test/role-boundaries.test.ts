import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import { createTestDb } from "@jiaoji/db/testing";
import { users } from "@jiaoji/identity/db";
import type { ActivityView } from "@jiaoji/schema";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createActivityModule } from "./support/local/activity";
import { createEventApi, createEventModule, createSignupApi } from "./support/local/events";

const origin = "https://roles.test";
const clock = () => new Date("2027-05-18T12:00:00+08:00");
const owner = randomUUID();
const admin = randomUUID();
const staff = randomUUID();
const judge = randomUUID();
const guest = randomUUID();
const author = randomUUID();
const outsider = randomUUID();
const participants = [admin, staff, judge, guest, author];
let database: Awaited<ReturnType<typeof createTestDb>>;
let events: ReturnType<typeof createEventModule>["service"];
let activity: ReturnType<typeof createActivityModule>["service"];
let signups: ReturnType<typeof createSignupApi>;

beforeAll(async () => {
  database = await createTestDb();
  const db = database.db as unknown as Db;
  const nobody = async () => null;
  events = createEventModule(db, nobody, origin, { clock }).service;
  activity = createActivityModule(db, nobody, origin, { clock }).service;
  signups = createSignupApi(db, clock);
  const names = ["主办人", "林墨", "阿洛", "方晴", "苏雨", "高云", "小白"];
  await db.insert(users).values(
    [owner, ...participants, outsider].map((id, index) => ({
      id,
      displayName: names[index]!,
      handle: `attendee${index}`,
    })),
  );
}, 60_000);
afterAll(async () => database?.pg.close());

async function workshop() {
  const draft = await events.create(owner, {
    title: "河岸创作夜",
    description: "现场评审海报作品",
    starts_at: "2027-05-18T09:00:00+08:00",
    ends_at: "2027-05-18T21:00:00+08:00",
    location: "河岸工坊",
  });
  const { id, code } = await events.publish(owner, draft.id);
  if (!code) throw new Error("缺少邀请码");
  for (const user of participants) await events.join(user, code);
  await events.setDuties(owner, id, admin, ["admin"]);
  await events.setDuties(admin, id, staff, ["staff"]);
  await events.setDuties(admin, id, judge, ["judge"]);
  await events.setDuties(admin, id, guest, ["guest"]);
  return { id, code };
}

const act = (user: string, eventId: string, id: string, action: string, input: unknown = {}) =>
  activity.act(user, eventId, id, { action, input, request_id: randomUUID() });

function contest(view: ActivityView | undefined) {
  if (view?.kind !== "contest") throw new Error("没有比赛板块");
  return view;
}

async function view(user: string, eventId: string, id: string) {
  const { items } = await activity.list(user, eventId);
  return contest(items.find((item) => item.id === id));
}

const criteria = [{ id: randomUUID(), name: "实用性", max: 10 }];

async function competition(eventId: string, judges: string[]) {
  const board = await activity.create(admin, eventId, { kind: "board" });
  await act(author, eventId, board.id, "submit", { title: "纸鸢", summary: "", url: "" });
  const match = contest(
    await activity.create(admin, eventId, {
      kind: "contest",
      config: { judges, criteria, tracks: [], audience_votes: 3, closes_at: null },
      links: { entries: board.id },
    }),
  );
  const entry = match.data.entries[0]!;
  const score = (user: string) =>
    act(user, eventId, match.id, "score", {
      entry_id: entry.id,
      scores: { [criteria[0]!.id]: 8 },
    });
  return { match, entry, score };
}

it("创建者能委派、撤销管理员，不能退出自己的活动；管理员能审批，不能任免或移出管理员", async () => {
  const { id, code } = await workshop();
  await events.setDuties(owner, id, staff, ["admin", "staff"]);
  await expect(events.leave(owner, id)).rejects.toMatchObject({ code: "conflict" });
  await expect(events.setDuties(admin, id, guest, ["guest", "admin"])).rejects.toMatchObject({
    code: "forbidden",
  });
  await expect(events.setDuties(admin, id, staff, ["staff"])).rejects.toMatchObject({
    code: "forbidden",
  });
  await expect(events.setMember(admin, id, staff, "remove")).rejects.toMatchObject({
    code: "forbidden",
  });
  await expect(events.setDuties(admin, id, admin, [])).rejects.toMatchObject({ code: "forbidden" });
  await events.setDuties(owner, id, staff, ["staff"]);
  await events.update(admin, id, { join_policy: "approval" });
  expect(await events.join(outsider, code)).toEqual({ state: "pending" });
  await events.setMember(admin, id, outsider, "approve");
  expect(await activity.list(outsider, id)).toMatchObject({ role: "member", onsite: false });
});

it("工作人员可补签，不能查看报名管理名单或导出；嘉宾可看日程，不能补签", async () => {
  const { id } = await workshop();
  const checkin = await activity.create(owner, id, { kind: "checkin" });
  const schedule = await activity.create(owner, id, { kind: "schedule" });
  const mark = (user: string) =>
    act(user, id, checkin.id, "mark", { user_id: guest, present: true });
  expect(await mark(staff)).toMatchObject({ data: { present: [{ user_id: guest }] } });
  await expect(events.members(staff, id)).rejects.toMatchObject({ code: "not_found" });
  await expect(activity.report(staff, id)).rejects.toMatchObject({ code: "forbidden" });
  await expect(events.setDuties(staff, id, staff, ["admin"])).rejects.toMatchObject({
    code: "not_found",
  });
  expect((await activity.list(guest, id)).items.map((item) => item.id)).not.toContain(schedule.id);
  await activity.update(owner, id, schedule.id, {
    version: schedule.version,
    config: {
      items: [
        {
          id: randomUUID(),
          title: "作品讲解",
          starts_at: clock().toISOString(),
          ends_at: null,
          track: "",
          location: "河岸工坊",
          speaker: "",
          description: "",
        },
      ],
    },
  });
  const seen = await activity.list(guest, id);
  expect(seen.items.map((item) => item.id)).toContain(schedule.id);
  expect(seen).toMatchObject({ role: "member", participant: true, onsite: false });
  await expect(mark(guest)).rejects.toMatchObject({ code: "forbidden" });
  await expect(events.members(guest, id)).rejects.toMatchObject({ code: "not_found" });
});

it("评委标签不自动赋权，指定比赛才可打分，兼普通成员可投票，不可公布、自评或跨比赛打分", async () => {
  const { id } = await workshop();
  const main = await competition(id, [judge, author]);
  const extra = await competition(id, [guest]);
  expect(await main.score(judge)).toMatchObject({ data: { is_judge: true } });
  await expect(main.score(author)).rejects.toMatchObject({ code: "forbidden" });
  await expect(extra.score(judge)).rejects.toMatchObject({ code: "forbidden" });
  await expect(main.score(admin)).rejects.toMatchObject({ code: "forbidden" });
  await expect(act(judge, id, main.match.id, "publish")).rejects.toMatchObject({
    code: "forbidden",
  });
  const voted = await act(judge, id, extra.match.id, "vote", {
    entry_id: extra.entry.id,
    on: true,
  });
  expect(voted).toMatchObject({
    data: { is_judge: false, my_votes: [extra.entry.id], my_scores: {} },
  });
  expect(await extra.score(guest)).toMatchObject({ data: { is_judge: true } });
});

it("比赛不能提前给场外账号授权，也不能把待审申请人设成评委", async () => {
  const { id, code } = await workshop();
  await expect(competition(id, [outsider])).rejects.toMatchObject({ code: "validation_failed" });
  await events.update(owner, id, { join_policy: "approval" });
  await events.join(outsider, code);
  const { match } = await competition(id, [judge]);
  await expect(
    activity.update(admin, id, match.id, {
      version: match.version,
      config: { ...match.config, judges: [outsider] },
    }),
  ).rejects.toMatchObject({ code: "validation_failed" });
  await events.setMember(admin, id, outsider, "approve");
  expect(await view(outsider, id, match.id)).toMatchObject({ data: { is_judge: false } });
});

async function reenterJudge(operation: string) {
  const { id, code } = await workshop();
  await events.setDuties(admin, id, judge, ["judge", "staff"]);
  const { match, score } = await competition(id, [judge, guest]);
  await score(judge);
  if (operation === "leave") await events.leave(judge, id);
  else await events.setMember(admin, id, judge, "remove");
  await expect(score(judge)).rejects.toMatchObject({ code: "not_found" });
  if (operation === "leave") await events.join(judge, code);
  else await events.setMember(admin, id, judge, "approve");
  expect(await activity.list(judge, id)).toMatchObject({ onsite: false, role: "member" });
  expect(await view(judge, id, match.id)).toMatchObject({
    data: { is_judge: false, my_scores: {} },
  });
  await expect(score(judge)).rejects.toMatchObject({ code: "forbidden" });
  return { id, match, score };
}

it.each(["leave", "remove"])(
  "同一时刻 %s 又入场，原评委和现场权限均失效，重新指定后才可评",
  async (operation) => {
    const { id, match, score } = await reenterJudge(operation);
    const current = await view(admin, id, match.id);
    expect(current.data.results).toMatchObject([{ judged_by: 0, score: null }]);
    expect(current.config.judges).toEqual([guest]);
    await expect(
      activity.update(admin, id, match.id, {
        version: match.version,
        config: match.config,
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    const renewed = await activity.update(admin, id, match.id, {
      version: current.version,
      config: { ...current.config, judges: [judge] },
    });
    expect(await view(judge, id, match.id)).toMatchObject({
      data: { is_judge: true, my_scores: {} },
    });
    await expect(
      activity.update(admin, id, match.id, {
        version: renewed.version,
        config: { ...renewed.config, criteria: [{ ...criteria[0]!, max: 20 }] },
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    await score(judge);
  },
);

it("重复报名、更新其他职责不会换掉任命，客户端看不到入场编号也不能提交编号", async () => {
  const { id, code } = await workshop();
  const { match, score } = await competition(id, [judge]);
  const record = async () =>
    (await signups.roster({ event_id: id })).members.find((row) => row.id === judge);
  const before = await record();
  expect(before).toMatchObject({ admission_id: expect.any(String) });
  await events.join(judge, code);
  await events.admit(judge, id, ["guest"]);
  await events.setDuties(admin, id, judge, ["staff", "judge"]);
  expect(await record()).toEqual(before);
  const config = { ...match.config, judgeAdmissions: { [judge]: randomUUID() } };
  const saved = await activity.update(owner, id, match.id, { config, version: match.version });
  expect(saved.config).toEqual(match.config);
  expect(JSON.stringify(await score(judge))).not.toMatch(/admission_id|judgeAdmissions/);
  expect(JSON.stringify(await events.members(owner, id))).not.toContain("admission_id");
});

function withoutAdmissions(merged: boolean, onLockedRead: () => void, onlyJudge = false) {
  const db = database.db as unknown as Db;
  const { gates, hosts } = createEventApi(db);
  type Options = NonNullable<Parameters<typeof createActivityModule>[3]>;
  const directory: NonNullable<Options["signups"]> = signups;
  return createActivityModule(db, async () => null, origin, {
    clock,
    // 旧接口只读场次，同进程装配还会在锁内复查入场记录。
    ...(merged ? {} : { events: { gates, hosts } }),
    signups: {
      ...signups,
      roster: async (input, tx) => {
        const { members } = await directory.roster(input, tx);
        if (tx) onLockedRead();
        return {
          members: members.map(({ admission_id, ...member }) =>
            onlyJudge && member.id !== judge ? { ...member, admission_id } : member,
          ),
        };
      },
    },
  }).service;
}

it.each([
  { mode: "旧场次接口，全部缺失", merged: false, onlyJudge: false, code: "conflict" },
  { mode: "同进程锁内核对，全部缺失", merged: true, onlyJudge: false, code: "not_found" },
  { mode: "旧场次接口，仅本人缺失", merged: false, onlyJudge: true, code: "forbidden" },
  { mode: "同进程锁内核对，仅本人缺失", merged: true, onlyJudge: true, code: "not_found" },
])("旧报名服务没有入场标识，不返回评分或开放打分 · $mode", async ({ merged, onlyJudge, code }) => {
  const { id } = await workshop();
  const { match, entry, score } = await competition(id, onlyJudge ? [judge, guest] : [judge]);
  await score(judge);
  const saved = (await view(judge, id, match.id)).data.my_scores;
  expect(saved).toEqual({ [entry.id]: { [criteria[0]!.id]: 8 } });
  let lockedRead = false;
  const older = withoutAdmissions(
    merged,
    () => {
      lockedRead = true;
    },
    onlyJudge,
  );
  const seen = (await older.list(judge, id)).items.find((item) => item.id === match.id);
  if (onlyJudge) {
    // 仍有一位有效评委时比赛可见，但成员看不到任命和自己上次的分数。
    expect(seen).toMatchObject({ config: { judges: [] }, data: { is_judge: false } });
    expect(contest(seen).data.my_scores).toEqual({});
  } else expect(seen).toBeUndefined();
  await expect(
    older.act(judge, id, match.id, {
      action: "score",
      input: { entry_id: entry.id, scores: { [criteria[0]!.id]: 9 } },
      request_id: randomUUID(),
    }),
  ).rejects.toMatchObject({ code });
  expect(lockedRead).toBe(merged);
  expect((await view(judge, id, match.id)).data.my_scores).toEqual(saved);
});

it("唯一评委离场再回来，管理端清空任命，他本人也不能看到未配置的比赛", async () => {
  const { id, code } = await workshop();
  const { match, score } = await competition(id, [judge]);
  await score(judge);
  await events.leave(judge, id);
  await events.join(judge, code);
  expect((await view(admin, id, match.id)).config.judges).toEqual([]);
  expect((await activity.list(judge, id)).items.map((item) => item.id)).not.toContain(match.id);
  await expect(score(judge)).rejects.toMatchObject({ code: "conflict" });
});

it("评委离场不改已公布的结果", async () => {
  const { id } = await workshop();
  const { match, score } = await competition(id, [judge]);
  await score(judge);
  const published = contest(await act(admin, id, match.id, "publish"));
  await events.setMember(owner, id, judge, "remove");
  expect((await view(guest, id, match.id)).data.results).toEqual(published.data.results);
  expect(published.data.results).toMatchObject([{ score: 8, judged_by: 1 }]);
});

it("同一个人换场不沿用任命，在一场退出也不影响另一场", async () => {
  const first = await workshop();
  const second = await workshop();
  const main = await competition(first.id, [judge]);
  const other = await competition(second.id, [guest]);
  await expect(other.score(judge)).rejects.toMatchObject({ code: "forbidden" });
  await events.leave(judge, second.id);
  await main.score(judge);
});
