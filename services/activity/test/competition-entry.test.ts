import { randomUUID } from "node:crypto";
import { createTestDb } from "@jiaoji/db/testing";
import type { Db } from "@jiaoji/db";
import type { CompetitionEntry, ActivityView, EntryView } from "@jiaoji/schema";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createActivityApi } from "../src/public";
import { copyConfiguration } from "../src/copy/service";
import { listRows } from "../src/service/store";
import { activity } from "./fixtures/contest-room";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60000);
afterAll(async () => memory?.pg.close());

const conflict = { code: "conflict" };
const denied = { code: "forbidden" };
const work = { title: "河畔清晨", summary: "一组湿地照片", url: "" };
const asBoard = (row?: ActivityView) => {
  if (row?.kind !== "board") throw new Error("缺少作品板块");
  return row;
};

function roomApi(scene: ReturnType<typeof activity>) {
  const { signups, eventId, service, gate, now } = scene;
  return createActivityApi(
    db,
    {
      roster: signups.roster,
      async standing(input) {
        const { standing } = await signups.standing(input);
        if (!standing || !input.verify_event) return { standing };
        const event = {
          id: eventId,
          ended: false,
          admission_id: scene.admissions.get(input.user_id)!,
        };
        return { standing: { ...standing, event } };
      },
    },
    service.report,
    { gates: async () => ({ events: [gate] }) },
    () => now,
  );
}

async function room(competition_entry?: CompetitionEntry) {
  const scene = activity(db, true);
  const { service, eventId, host, visitor, action } = scene;
  const api = roomApi(scene);
  const input = {
    template_id: "hackathon" as const,
    event_id: eventId,
    user_id: host,
    competition_entry,
  };
  const initial = await api.applyPreset(input);
  const board = initial.activities.find((item) => item.kind === "board")!;
  const teams = initial.activities.find((item) => item.kind === "team");
  const contest = initial.activities.find((item) => item.kind === "contest")!;
  const read = async (who = visitor) =>
    asBoard((await service.list(who, eventId)).items.find((row) => row.id === board.id));
  const submit = async (who = visitor, data: object = {}) =>
    asBoard(await action(who, board.id, "submit", { ...work, ...data })).data.entries;
  const remove = async (who: string, id: string, data: object = {}) =>
    asBoard(await action(who, board.id, "remove", { entry_id: id, ...data })).data.entries;
  const home = async () =>
    (await api.home({ event_id: eventId, user_id: visitor })).modules.find(
      (item) => item.activity_id === board.id,
    );
  expect(contest.links.entries).toBe(board.id);
  return { ...scene, input, api, initial, board, teams, contest, read, submit, remove, home };
}

type Room = Awaited<ReturnType<typeof room>>;

async function join({ action, teams, visitor, judge }: Room) {
  const team = await action(judge, teams!.id, "create", { name: "向阳队", recruiting: "一起拍摄" });
  if (team.kind !== "team") throw new Error("建队失败");
  const team_id = team.data.my_team_id!;
  await action(visitor, teams!.id, "apply", { team_id, note: "" });
  await action(judge, teams!.id, "accept", { team_id, user_id: visitor });
  return team_id;
}

function confirmed(entry: EntryView, user: string, team: string | null) {
  return {
    expected_entry_id: entry.id,
    expected_user_id: user,
    expected_team_id: team,
    expected_updated_at: entry.updated_at,
  };
}

it("个人赛从首次建场就不接组队，交个人作品仍能入选、评选并防止自投", async () => {
  const { teams, board, submit, visitor, host, eventId, contest, service, action, home } =
    await room("individual");
  expect(teams).toBeUndefined();
  expect(board.links).toEqual({});
  expect((await home())?.actions).toContain("submit");
  const [entry] = await submit(visitor, { expected_team_id: null, expected_entry_id: null });
  expect(entry).toMatchObject({ team_id: null, members: [{ user_id: visitor }], mine: true });
  const group = await service.create(host, eventId, { kind: "team" });
  await action(visitor, group.id, "create", { name: "临时队", recruiting: "" });
  const [edited] = await submit(visitor, { ...confirmed(entry!, visitor, null), title: "晚霞" });
  expect(edited).toMatchObject({ id: entry!.id, team_id: null });
  const source = (await service.list(host, eventId)).items.find((row) => row.id === contest.id)!;
  const match = await service.update(host, eventId, contest.id, {
    version: 0,
    config: { ...source.config, scoring: "audience" },
  });
  expect(match.data).toMatchObject({ entries: [{ id: entry!.id, title: "晚霞" }] });
  await expect(
    action(visitor, contest.id, "vote", { entry_id: entry!.id, on: true }),
  ).rejects.toMatchObject(denied);
});

it.each(["team", undefined] as const)(
  "组队赛及旧模板 %s 未入队不能交件，入队后队员共用一份",
  async (mode) => {
    const scene = await room(mode);
    const { teams, board, submit, visitor, judge, home, action, read } = scene;
    expect(board.links.teams).toBe(teams!.id);
    expect((await read()).data.allow_solo).toBeUndefined();
    expect((await home())?.actions).not.toContain("submit");
    await expect(submit()).rejects.toMatchObject(conflict);
    await expect(submit(visitor, { expected_team_id: null })).rejects.toMatchObject(conflict);
    const team = await join(scene);
    await expect(submit(visitor, { expected_team_id: null })).rejects.toMatchObject(conflict);
    const [entry] = await submit(visitor, { expected_team_id: team });
    expect(entry?.team_id).toBe(team);
    expect(entry?.members).toHaveLength(2);
    expect(await submit(judge)).toMatchObject([{ id: entry!.id, mine: true }]);
    await action(visitor, teams!.id, "leave", { team_id: team });
    await expect(submit()).rejects.toMatchObject(conflict);
  },
);

it("混合赛先个人交件再入队，修改个人作品不替换队伍作品，两份可独立撤回", async () => {
  const scene = await room("either");
  const { visitor, judge, read, home, submit, remove, api, eventId } = scene;
  expect((await read()).data).toEqual({ by_team: true, allow_solo: true, entries: [] });
  expect((await home())?.actions).toContain("submit");
  const solo = (await submit())[0]!;
  const team = await join(scene);
  const both = await submit(visitor, {
    title: "团队合影",
    expected_team_id: team,
    expected_entry_id: null,
  });
  const group = both.find((entry) => entry.team_id === team)!;
  expect(both.filter((entry) => entry.mine)).toHaveLength(2);
  expect(group.members).toHaveLength(2);
  const edited = await submit(visitor, { ...confirmed(solo, visitor, team), title: "个人新作" });
  expect(edited.find((entry) => entry.id === group.id)).toEqual(group);
  const personal = edited.find((entry) => entry.id === solo.id)!;
  expect(personal).toMatchObject({
    team_id: null,
    title: "个人新作",
    members: [{ user_id: visitor }],
  });
  const updated = await submit(judge, { ...confirmed(group, judge, team), title: "队伍新作" });
  expect(updated.find((item) => !item.team_id)).toEqual({ ...personal, mine: false });
  expect((await api.projects({ event_id: eventId })).items).toContainEqual(
    expect.objectContaining({
      id: solo.id,
      team_name: null,
      members: [visitor],
    }),
  );
  expect(await remove(visitor, solo.id, confirmed(personal, visitor, team))).toMatchObject([
    { id: group.id },
  ]);
  expect(await remove(judge, group.id)).toEqual([]);
});

it("混合赛中途换队或换账号、队友修改过作品、旧入场的表单都不能改写或撤回", async () => {
  const scene = await room("either");
  const { submit, remove, visitor, judge, admissions, read, action, board } = scene;
  const solo = (await submit())[0]!;
  const stale = confirmed(solo, visitor, null);
  const team = await join(scene);
  await expect(submit(visitor, stale)).rejects.toMatchObject(conflict);
  await expect(remove(visitor, solo.id, stale)).rejects.toMatchObject(conflict);
  await expect(submit(judge, confirmed(solo, visitor, team))).rejects.toMatchObject(conflict);
  await expect(remove(judge, solo.id, confirmed(solo, visitor, team))).rejects.toMatchObject(
    conflict,
  );
  await expect(submit(judge, confirmed(solo, judge, team))).rejects.toMatchObject(conflict);
  await expect(remove(judge, solo.id)).rejects.toMatchObject(denied);
  await expect(
    action(judge, board.id, "poster", { entry_id: solo.id, consent: true }),
  ).rejects.toMatchObject(denied);
  const group = (await submit()).find((item) => item.team_id === team)!;
  const prior = confirmed(group, visitor, team);
  await submit(judge, { title: "第二版" });
  await expect(submit(visitor, prior)).rejects.toMatchObject(conflict);
  await expect(remove(visitor, group.id, prior)).rejects.toMatchObject(conflict);
  expect((await read()).data.entries.find((item) => item.id === solo.id)).toEqual(solo);
  admissions.set(visitor, randomUUID());
  expect((await read()).data.entries.map((item) => item.id)).not.toContain(solo.id);
  await expect(submit(visitor, stale)).rejects.toMatchObject(conflict);
  await expect(remove(visitor, solo.id)).rejects.toMatchObject(denied);
});

it("入队前的个人署名与分工不带给队伍，撤回队伍作品也不影响个人署名", async () => {
  const scene = await room("either");
  const { action, board, visitor, submit, remove, read } = scene;
  const solo = (await submit())[0]!;
  const identity = { entry_id: solo.id, expected_user_id: visitor };
  await action(visitor, board.id, "poster", { ...identity, consent: true });
  await action(visitor, board.id, "contribution", { ...identity, description: "独立取景" });
  const team = await join(scene);
  const group = (await submit()).find((item) => item.team_id === team)!;
  expect(group).toMatchObject({ contributions: [], poster_members: [] });
  await remove(visitor, group.id, confirmed(group, visitor, team));
  expect((await read()).data.entries).toMatchObject([
    {
      id: solo.id,
      poster_members: [{ user_id: visitor }],
      contributions: [{ user_id: visitor, description: "独立取景" }],
    },
  ]);
});

it("混合起草不会把已加入的队伍取作个人稿材料，纯组队起草仍按实际队伍核对", async () => {
  for (const mode of ["team", "either"] as const) {
    const scene = await room(mode);
    const { visitor, board, eventId, api } = scene;
    const draft = () =>
      api.creationSource({
        operation: "submit_project",
        event_id: eventId,
        user_id: visitor,
        activity_id: board.id,
      });
    if (mode === "team") await expect(draft()).rejects.toMatchObject(conflict);
    else expect(Object.keys(await draft())).toEqual(["revision"]);
    await join(scene);
    const current = await draft();
    if (mode === "team") expect(current.linked_team).toContain("向阳队");
    else expect(Object.keys(current)).toEqual(["revision"]);
  }
});

it("已收件时不能改混合规则，旧设置请求不误清除，隐藏旧作品也不解锁", async () => {
  const { board, input, api, eventId, service, host, submit, read, admissions, visitor } =
    await room("either");
  const [old] = await submit();
  const retry = await api.applyPreset({ ...input, competition_entry: "individual" });
  expect(retry.created).toBe(false);
  expect((await read()).data.entries).toEqual([old]);
  const patch = (version: number, allow_solo?: boolean) =>
    service.update(host, eventId, board.id, {
      version,
      config: { closes_at: null, ...(allow_solo !== undefined && { allow_solo }) },
    });
  await expect(patch(0, false)).rejects.toMatchObject(conflict);
  expect((await patch(0)).config).toMatchObject({ allow_solo: true });
  admissions.delete(visitor);
  expect((await read(host)).data.entries).toEqual([]);
  await expect(patch(1, false)).rejects.toMatchObject(conflict);
  await expect(
    service.update(host, eventId, board.id, { version: 1, links: {} }),
  ).rejects.toMatchObject(conflict);
});

it("复制沿用现场调整的混合模式和新编号，不复制作品、署名或提交时间", async () => {
  const { board, service, eventId, host, visitor, signups, input, submit } = await room("team");
  await service.update(host, eventId, board.id, {
    version: 0,
    config: { closes_at: "2032-01-01T00:00:00Z", allow_solo: true },
  });
  await submit(visitor);
  const event_id = randomUUID();
  const signupsForBoth = {
    roster: signups.roster,
    standing: () => signups.standing({ user_id: host, event_id: eventId }),
  };
  const copied = await copyConfiguration(db, signupsForBoth, {
    ...input,
    source_event_id: eventId,
    event_id,
  });
  const rows = await listRows(db, event_id);
  const target = rows.find((row) => row.kind === "board")!;
  expect(copied.created).toBe(true);
  expect(target.id).not.toEqual(board.id);
  expect(target.links.teams).not.toEqual(board.links.teams);
  expect(target.links.teams).toEqual(rows.find((row) => row.kind === "team")!.id);
  expect(target.config).toEqual({ closes_at: null, allow_solo: true });
  expect(target.state).toEqual({ entries: {} });
  expect(JSON.stringify(rows)).not.toContain(visitor);
});

it("球赛沿用比赛板块的手工录分，队伍可直接比赛，无需交作品", async () => {
  const scene = await room("team");
  const { contest, teams, action, service, host, eventId } = scene;
  const team = await join(scene);
  const before = (await service.list(host, eventId)).items.find((item) => item.id === contest.id)!;
  await service.update(host, eventId, contest.id, {
    version: before.version,
    config: { ...before.config, source: "teams", scoring: "manual" },
    links: { teams: teams!.id },
  });
  const record = { entry_id: team, rank: 1, scoreline: "2 比 1" };
  await action(host, contest.id, "record", record);
  const published = await action(host, contest.id, "publish");
  expect(published.data).toMatchObject({ results: [{ ...record, title: "向阳队" }] });
});

it("混合赛两队都有作品，伪造对方队伍或作品编号不能改件、撤件或取得署名", async () => {
  const scene = await room("either");
  const { visitor, reviewer, teams, submit, remove, read, action, board } = scene;
  const local = await join(scene);
  const first = (await submit())[0]!;
  const other = await action(reviewer, teams!.id, "create", { name: "远山队", recruiting: "" });
  if (other.kind !== "team") throw new Error("缺少组队板块");
  const remote = other.data.my_team_id!;
  const second = (await submit(reviewer, { title: "另一队的作品" })).find((item) => item.mine)!;
  expect(second.team_id).toBe(remote);
  const forged = confirmed(second, visitor, remote);
  await expect(submit(visitor, forged)).rejects.toMatchObject(conflict);
  await expect(remove(visitor, second.id, forged)).rejects.toMatchObject(conflict);
  const wrongTarget = confirmed(second, visitor, local);
  await expect(submit(visitor, wrongTarget)).rejects.toMatchObject(conflict);
  await expect(remove(visitor, second.id, wrongTarget)).rejects.toMatchObject(denied);
  await expect(
    action(visitor, board.id, "poster", { entry_id: second.id, consent: true }),
  ).rejects.toMatchObject(denied);
  const entries = (await read()).data.entries;
  expect(entries.find((item) => item.mine)).toEqual(first);
  expect(entries.find((item) => !item.mine)).toEqual({ ...second, mine: false });
});
